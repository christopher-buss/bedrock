import {
	ApiError,
	type OpenCloudError,
	type RequestOptions,
	type Result,
	UnexpectedResponseError,
} from "@bedrock-rbx/ocale";
import type { AssetsClient } from "@bedrock-rbx/ocale/assets";
import type {
	DeveloperProduct,
	DeveloperProductsClient,
} from "@bedrock-rbx/ocale/developer-products";

import { derivePriceFields } from "../core/derive-price-fields.ts";
import { shouldReuploadIcon } from "../core/icons.ts";
import type { ResourceLiveState } from "../core/live-state.ts";
import { REDACTED_ICON_BYTES, withRedactedIcon } from "../core/redacted-icon.ts";
import type { DeveloperProductDesiredState, ResourceCurrentState } from "../core/resources.ts";
import { retiredListing } from "../core/retired-resource-name.ts";
import type { ResourceApplyContext, ResourceDriver } from "../ports/resource-driver.ts";
import { asRobloxAssetId, type RobloxAssetId } from "../types/ids.ts";
import { applyRequestOptions, createRequestOptions } from "./create-request-options.ts";
import { iconReader } from "./download-icon.ts";
import { createRetirementClock } from "./retirement-clock.ts";

/**
 * Dependencies of `createDeveloperProductDriver`. `universeId` is captured
 * at construction time (matching `GamePassDriverDeps`) so each driver
 * instance is bound to a single universe; multi-universe deploys construct
 * one driver per universe. `readFile` exists on the driver (not upstream
 * in shell) because icon hashes flow through `diff` but bytes do not.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type { HttpClient } from "@bedrock-rbx/ocale";
 * import { DeveloperProductsClient } from "@bedrock-rbx/ocale/developer-products";
 * import { asRobloxAssetId, type DeveloperProductDriverDeps } from "@bedrock-rbx/core";
 *
 * const httpClient: HttpClient = {
 *     async request() {
 *         return { data: { body: {}, headers: {}, status: 200 }, success: true };
 *     },
 * };
 *
 * const deps: DeveloperProductDriverDeps = {
 *     client: new DeveloperProductsClient({
 *         credential: { apiKey: "rbx-your-key", kind: "apiKey" },
 *         httpClient,
 *         sleep: async () => {},
 *     }),
 *     readFile: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
 *     universeId: asRobloxAssetId("1234567890"),
 * };
 *
 * expect(deps.universeId).toBe("1234567890");
 * ```
 */
export interface DeveloperProductDriverDeps {
	/**
	 * Asset delivery client. When given, the Driver can download the stored
	 * icon of a live item through `readIcon`.
	 *
	 * @since 0.5.0
	 */
	readonly assets?: AssetsClient;
	/**
	 * Configured developer-products client from
	 * `@bedrock-rbx/ocale/developer-products`.
	 */
	readonly client: DeveloperProductsClient;
	/**
	 * Reads icon bytes for upload; rejections propagate out of `create` and
	 * `update`.
	 */
	readonly readFile: (path: string) => Promise<Uint8Array>;
	/**
	 * Waits between name read-backs after an update. Defaults to a real
	 * timer.
	 *
	 * @since 0.5.0
	 */
	readonly sleep?: (ms: number) => Promise<void>;
	/** Universe that owns every developer product this driver creates. */
	readonly universeId: RobloxAssetId;
}

interface UpdateInputs {
	readonly context: ResourceApplyContext | undefined;
	readonly current: ResourceCurrentState<"developerProduct">;
	readonly desired: DeveloperProductDesiredState;
}

interface RetirementInputs {
	readonly context: ResourceApplyContext | undefined;
	readonly current: ResourceCurrentState<"developerProduct">;
	readonly now: Date;
}

/**
 * Wraps {@link DeveloperProductsClient} as a
 * `ResourceDriver<"developerProduct">` that maps a desired-state entry to an
 * ocale create or update call and the response back to a
 * `ResourceCurrentState<"developerProduct">`. The `update` path consumes the
 * upstream `204 No Content` response and synthesizes the post-update
 * `ResourceCurrentState` from `desired` plus the existing `current.outputs`.
 * An update that re-uploads the icon issues a follow-up `get` to read the new
 * `iconImageAssetId`, because Roblox creates a new asset for each upload.
 * An update that changes the name also reads the product back, so the
 * recorded `name` is the one Roblox stored after its text filter; create
 * records the name from the create response. A read that still returns the
 * pre-update name is retried a bounded number of times.
 * Apply context can force that upload despite unchanged local hashes. A
 * follow-up response without an icon ID fails rather than accepting
 * restoration.
 *
 * Upstream `OpenCloudError` results pass through as `Result` failures.
 *
 * @since 0.1.0
 *
 * @param deps - Injected ocale client and owning universe.
 * @returns A driver indexable by `"developerProduct"` in a `DriverRegistry`.
 *
 * @example
 *
 * ```ts
 * import type { HttpClient } from "@bedrock-rbx/ocale";
 * import { DeveloperProductsClient } from "@bedrock-rbx/ocale/developer-products";
 * import {
 *     asResourceKey,
 *     asRobloxAssetId,
 *     createDeveloperProductDriver,
 * } from "@bedrock-rbx/core";
 *
 * const httpClient: HttpClient = {
 *     async request() {
 *         return {
 *             data: {
 *                 body: {
 *                     createdTimestamp: "2024-01-15T10:30:00.000Z",
 *                     description: "Stocks the player up with 1,000 premium gems.",
 *                     iconImageAssetId: null,
 *                     isForSale: false,
 *                     isImmutable: false,
 *                     isManagedPricingEnabled: false,
 *                     name: "Gem Pack",
 *                     priceInformation: null,
 *                     productId: 9_876_543_210,
 *                     universeId: 1_234_567_890,
 *                     updatedTimestamp: "2024-01-15T10:30:00.000Z",
 *                 },
 *                 headers: {},
 *                 status: 200,
 *             },
 *             success: true,
 *         };
 *     },
 * };
 *
 * const driver = createDeveloperProductDriver({
 *     client: new DeveloperProductsClient({
 *         credential: { apiKey: "rbx-your-key", kind: "apiKey" },
 *         httpClient,
 *         sleep: async () => {},
 *     }),
 *     readFile: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
 *     universeId: asRobloxAssetId("1234567890"),
 * });
 *
 * return driver
 *     .create({
 *         description: "Stocks the player up with 1,000 premium gems.",
 *         key: asResourceKey("gem-pack"),
 *         kind: "developerProduct",
 *         name: "Gem Pack",
 *         price: undefined,
 *     })
 *     .then((result) => {
 *         expect(result.success).toBeTrue();
 *         if (result.success) {
 *             expect(result.data.outputs.productId).toBe("9876543210");
 *         }
 *     });
 * ```
 */
export function createDeveloperProductDriver(
	deps: DeveloperProductDriverDeps,
): ResourceDriver<"developerProduct"> {
	const effective: DeveloperProductDriverDeps = {
		...deps,
		readFile: withRedactedIcon(deps.readFile),
	};
	const retirementTime = createRetirementClock();
	return {
		async create(desired, context) {
			return createOneAsync(effective, { context, desired });
		},
		async list(context) {
			return listProductsAsync(effective, applyRequestOptions(context));
		},
		async read(id, context) {
			return readProductAsync(effective, {
				options: applyRequestOptions(context),
				productId: id,
			});
		},
		...iconReader(deps.assets, (live) => live.outputs.iconImageAssetId),
		async retire(current, context) {
			return retireOneAsync(effective, { context, current, now: retirementTime() });
		},
		// eslint-disable-next-line better-max-params/better-max-params -- signature is fixed by the ResourceDriver.update port contract (current, desired, context).
		async update(current, desired, context) {
			return updateOneAsync(effective, { context, current, desired });
		},
	};
}

function toLiveState(data: DeveloperProduct): ResourceLiveState<"developerProduct"> {
	return {
		name: data.name,
		description: data.description,
		isManagedPricingEnabled: data.isManagedPricingEnabled,
		kind: "developerProduct",
		outputs: {
			iconImageAssetId:
				data.iconImageAssetId === undefined
					? undefined
					: asRobloxAssetId(data.iconImageAssetId),
			productId: asRobloxAssetId(data.id),
		},
		price: data.isForSale ? data.price?.defaultPriceInRobux : undefined,
	};
}

async function readProductAsync(
	deps: DeveloperProductDriverDeps,
	{
		options,
		productId,
	}: { readonly options: RequestOptions | undefined; readonly productId: RobloxAssetId },
): Promise<Result<ResourceLiveState<"developerProduct"> | undefined, OpenCloudError>> {
	const fetched = await deps.client.get({ productId, universeId: deps.universeId }, options);
	if (!fetched.success) {
		if (fetched.err instanceof ApiError && fetched.err.statusCode === 404) {
			return { data: undefined, success: true };
		}

		return fetched;
	}

	return { data: toLiveState(fetched.data), success: true };
}

async function listProductsAsync(
	deps: DeveloperProductDriverDeps,
	options: RequestOptions | undefined,
): Promise<
	Result<ReadonlyMap<RobloxAssetId, ResourceLiveState<"developerProduct">>, OpenCloudError>
> {
	const products = new Map<RobloxAssetId, ResourceLiveState<"developerProduct">>();
	let pageToken: string | undefined;
	do {
		const listed = await deps.client.list(
			{
				universeId: deps.universeId,
				...(pageToken === undefined ? {} : { pageToken }),
			},
			options,
		);
		if (!listed.success) {
			return listed;
		}

		for (const product of listed.data.items) {
			products.set(asRobloxAssetId(product.id), toLiveState(product));
		}

		pageToken = listed.data.nextPageToken;
	} while (pageToken !== undefined && pageToken !== "");
	return { data: products, success: true };
}

async function retireOneAsync(
	dependencies: DeveloperProductDriverDeps,
	{ context, current, now }: RetirementInputs,
): Promise<Result<undefined, OpenCloudError>> {
	const options = applyRequestOptions(context);
	const updated = await dependencies.client.update(
		{
			...retiredListing(now),
			productId: current.outputs.productId,
			universeId: dependencies.universeId,
		},
		options,
	);
	if (!updated.success) {
		return updated;
	}

	// Product state records only the source-language icon, as a singular asset
	// ID.
	if (current.outputs.iconImageAssetId !== undefined) {
		return dependencies.client.localization.uploadIcon(
			{
				image: new Uint8Array(REDACTED_ICON_BYTES),
				languageCode: "en_us",
				productId: current.outputs.productId,
			},
			options,
		);
	}

	return { data: undefined, success: true };
}

function toCurrentState(
	desired: DeveloperProductDesiredState,
	data: DeveloperProduct,
): Result<ResourceCurrentState<"developerProduct">, OpenCloudError> {
	const iconImageAssetId =
		data.iconImageAssetId === undefined ? undefined : asRobloxAssetId(data.iconImageAssetId);

	return {
		data: {
			...desired,
			name: data.name,
			isManagedPricingEnabled: data.isManagedPricingEnabled,
			outputs: {
				productId: asRobloxAssetId(data.id),
				...(iconImageAssetId === undefined ? {} : { iconImageAssetId }),
			},
		},
		success: true,
	};
}

async function createOneAsync(
	dependencies: DeveloperProductDriverDeps,
	{
		context,
		desired,
	}: {
		readonly context: ResourceApplyContext | undefined;
		readonly desired: DeveloperProductDesiredState;
	},
): Promise<Result<ResourceCurrentState<"developerProduct">, OpenCloudError>> {
	const imageFile =
		desired.icon === undefined ? undefined : await dependencies.readFile(desired.icon["en-us"]);
	const created = await dependencies.client.create(
		{
			name: desired.name,
			description: desired.description,
			universeId: dependencies.universeId,
			...(imageFile === undefined ? {} : { imageFile }),
			...derivePriceFields(desired),
			isManagedPricingEnabled: desired.isManagedPricingEnabled ?? false,
		},
		createRequestOptions(context),
	);
	if (!created.success) {
		return created;
	}

	return toCurrentState(desired, created.data);
}

const NAME_READ_ATTEMPTS = 3;
const NAME_READ_DELAY_MS = 1000;

async function defaultSleepAsync(ms: number): Promise<void> {
	await new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});
}

async function readBackAsync(
	dependencies: DeveloperProductDriverDeps,
	{
		context,
		current,
		isRename,
	}: Pick<UpdateInputs, "context" | "current"> & { readonly isRename: boolean },
): Promise<Result<DeveloperProduct, OpenCloudError>> {
	// GET is eventually consistent: a read can still return the pre-PATCH
	// name, so a renamed product is read again a bounded number of times.
	const sleep = dependencies.sleep ?? defaultSleepAsync;
	let attempt = 1;
	for (;;) {
		const fetched = await dependencies.client.get(
			{ productId: current.outputs.productId, universeId: dependencies.universeId },
			applyRequestOptions(context),
		);
		const isStale = fetched.success && isRename && fetched.data.name === current.name;
		if (!isStale || attempt >= NAME_READ_ATTEMPTS) {
			return fetched;
		}

		attempt += 1;
		await sleep(NAME_READ_DELAY_MS);
	}
}

async function resolveUpdatedStateAsync(
	dependencies: DeveloperProductDriverDeps,
	{
		context,
		current,
		desired,
		imageFile,
	}: UpdateInputs & { readonly imageFile: Uint8Array | undefined },
): Promise<Result<ResourceCurrentState<"developerProduct">, OpenCloudError>> {
	// The PATCH endpoint returns 204. Without an icon upload or a rename the
	// outputs and name are unchanged; an icon upload makes a new asset and a
	// rename can be filtered by Roblox, so read the product back.
	const isRename = current.name !== desired.name;
	if (imageFile === undefined && !isRename) {
		return { data: { ...desired, outputs: current.outputs }, success: true };
	}

	const fetched = await readBackAsync(dependencies, { context, current, isRename });
	if (!fetched.success) {
		return fetched;
	}

	if (imageFile !== undefined && fetched.data.iconImageAssetId === undefined) {
		return {
			err: new UnexpectedResponseError(
				"Malformed developer product response: iconImageAssetId missing after icon upload",
				{ statusCode: 200 },
			),
			success: false,
		};
	}

	return toCurrentState(desired, fetched.data);
}

async function updateOneAsync(
	dependencies: DeveloperProductDriverDeps,
	{ context, current, desired }: UpdateInputs,
): Promise<Result<ResourceCurrentState<"developerProduct">, OpenCloudError>> {
	const imageFile =
		desired.icon !== undefined &&
		(context?.forceIconUpload === true ||
			shouldReuploadIcon(current.iconFileHashes, desired.iconFileHashes))
			? await dependencies.readFile(desired.icon["en-us"])
			: undefined;
	const result = await dependencies.client.update(
		{
			name: desired.name,
			description: desired.description,
			productId: current.outputs.productId,
			universeId: dependencies.universeId,
			...(imageFile === undefined ? {} : { imageFile }),
			...derivePriceFields(desired),
			isManagedPricingEnabled: desired.isManagedPricingEnabled ?? false,
		},
		applyRequestOptions(context),
	);
	if (!result.success) {
		return result;
	}

	return resolveUpdatedStateAsync(dependencies, { context, current, desired, imageFile });
}
