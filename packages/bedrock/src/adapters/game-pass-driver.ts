import {
	ApiError,
	OpenCloudError,
	type RequestOptions,
	type Result,
	UnexpectedResponseError,
} from "@bedrock-rbx/ocale";
import type { AssetsClient } from "@bedrock-rbx/ocale/assets";
import type { GamePass, GamePassesClient } from "@bedrock-rbx/ocale/game-passes";
import { isRobloxLocalizationKey } from "@bedrock-rbx/ocale/locales";

import { derivePriceFields } from "../core/derive-price-fields.ts";
import { classifyGamePassOnSaleLimit } from "../core/game-pass-on-sale-limit.ts";
import { shouldReuploadIcon } from "../core/icons.ts";
import type { ResourceLiveState } from "../core/live-state.ts";
import { REDACTED_ICON_BYTES, withRedactedIcon } from "../core/redacted-icon.ts";
import type { GamePassDesiredState, ResourceCurrentState } from "../core/resources.ts";
import { retiredListing } from "../core/retired-resource-name.ts";
import type { ResourceApplyContext, ResourceDriver } from "../ports/resource-driver.ts";
import { asRobloxAssetId, type RobloxAssetId } from "../types/ids.ts";
import { applyRequestOptions, createRequestOptions } from "./create-request-options.ts";
import { iconReader } from "./download-icon.ts";
import { createRetirementClock } from "./retirement-clock.ts";

/**
 * `universeId` is captured at construction time rather than on
 * `GamePassDesiredState` so state files round-trip with Mantle's `PassInputs`
 * shape. `readFile` exists on the driver (not upstream in shell) because icon
 * hashes flow through `diff` but bytes do not.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type { HttpClient } from "@bedrock-rbx/ocale";
 * import { GamePassesClient } from "@bedrock-rbx/ocale/game-passes";
 * import { asRobloxAssetId, type GamePassDriverDeps } from "@bedrock-rbx/core";
 *
 * const httpClient: HttpClient = {
 *     async request() {
 *         return { data: { body: {}, headers: {}, status: 200 }, success: true };
 *     },
 * };
 *
 * const deps: GamePassDriverDeps = {
 *     client: new GamePassesClient({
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
export interface GamePassDriverDeps {
	/**
	 * Asset delivery client. When given, the Driver can download the stored
	 * icon of a live item through `readIcon`.
	 *
	 * @since 0.5.0
	 */
	readonly assets?: AssetsClient;
	/** Configured game-passes client from `@bedrock-rbx/ocale/game-passes`. */
	readonly client: GamePassesClient;
	/** Reads icon bytes for upload; rejections propagate out of `create`. */
	readonly readFile: (path: string) => Promise<Uint8Array>;
	/** Universe that owns every game pass this driver creates. */
	readonly universeId: RobloxAssetId;
}

/**
 * Wraps {@link GamePassesClient} as a `ResourceDriver<"gamePass">` that maps
 * a desired-state entry to an ocale create call and the response back to a
 * `ResourceCurrentState<"gamePass">`.
 * Updates send every managed scalar. An unchanged icon uploads only when apply
 * context forces restoration; uploaded icons always use a follow-up get to
 * record their new asset ID.
 *
 * Upstream `OpenCloudError` results pass through as `Result` failures, except
 * that a create or update rejected because the universe has reached the
 * on-sale limit surfaces as a `GamePassOnSaleLimitError`.
 * Filesystem errors from `deps.readFile` do not fit the `OpenCloudError`
 * shape and propagate as promise rejections; shell callers are expected to
 * translate them if a unified error surface is required.
 *
 * @since 0.1.0
 *
 * @param deps - Injected ocale client, file reader, and owning universe.
 * @returns A driver indexable by `"gamePass"` in a `DriverRegistry`.
 * @throws Whatever `deps.readFile` rejects with.
 *
 * @example
 *
 * ```ts
 * import type { HttpClient } from "@bedrock-rbx/ocale";
 * import { GamePassesClient } from "@bedrock-rbx/ocale/game-passes";
 * import {
 *     asResourceKey,
 *     asRobloxAssetId,
 *     asSha256Hex,
 *     createGamePassDriver,
 * } from "@bedrock-rbx/core";
 *
 * const httpClient: HttpClient = {
 *     async request() {
 *         return {
 *             data: {
 *                 body: {
 *                     createdTimestamp: "2024-01-15T10:30:00.000Z",
 *                     description: "Grants VIP perks.",
 *                     gamePassId: 9_876_543_210,
 *                     iconAssetId: 1_122_334_455,
 *                     isForSale: true,
 *                     isManagedPricingEnabled: false,
 *                     name: "VIP Pass",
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
 * const driver = createGamePassDriver({
 *     client: new GamePassesClient({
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
 *         description: "Grants VIP perks.",
 *         icon: { "en-us": "assets/vip-icon.png" },
 *         iconFileHashes: {
 *             "en-us": asSha256Hex(
 *                 "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *             ),
 *         },
 *         key: asResourceKey("vip-pass"),
 *         kind: "gamePass",
 *         name: "VIP Pass",
 *         price: 500,
 *     })
 *     .then((result) => {
 *         expect(result.success).toBeTrue();
 *         if (result.success) {
 *             expect(result.data.outputs.assetId).toBe("9876543210");
 *         }
 *     });
 * ```
 */
export function createGamePassDriver(deps: GamePassDriverDeps): ResourceDriver<"gamePass"> {
	const effective: GamePassDriverDeps = {
		...deps,
		readFile: withRedactedIcon(deps.readFile),
	};
	const retirementTime = createRetirementClock();
	return {
		async create(desired, context) {
			return createGamePassAsync(effective, { context, desired });
		},
		async list(context) {
			return listGamePassesAsync(effective, applyRequestOptions(context));
		},
		async read(id, context) {
			return readGamePassAsync(effective, {
				gamePassId: id,
				options: applyRequestOptions(context),
			});
		},
		...iconReader(deps.assets, (live) => live.outputs.iconAssetIds?.["en-us"]),
		async retire(current, context) {
			return retireGamePassAsync(effective, { context, current, now: retirementTime() });
		},
		// eslint-disable-next-line better-max-params/better-max-params -- signature is fixed by the ResourceDriver.update port contract (current, desired, context).
		async update(current, desired, context) {
			return updateGamePassAsync(effective, { context, current, desired });
		},
	};
}

function toLiveState(pass: GamePass): ResourceLiveState<"gamePass"> {
	return {
		name: pass.name,
		description: pass.description,
		isManagedPricingEnabled: pass.isManagedPricingEnabled,
		kind: "gamePass",
		outputs: {
			iconAssetIds:
				pass.iconAssetId === undefined
					? undefined
					: { "en-us": asRobloxAssetId(pass.iconAssetId) },
		},
		price: pass.isForSale ? pass.price?.defaultPriceInRobux : undefined,
	};
}

async function readGamePassAsync(
	deps: GamePassDriverDeps,
	{
		gamePassId,
		options,
	}: { readonly gamePassId: RobloxAssetId; readonly options: RequestOptions | undefined },
): Promise<Result<ResourceLiveState<"gamePass"> | undefined, OpenCloudError>> {
	const fetched = await deps.client.get({ gamePassId, universeId: deps.universeId }, options);
	if (!fetched.success) {
		if (fetched.err instanceof ApiError && fetched.err.statusCode === 404) {
			return { data: undefined, success: true };
		}

		return fetched;
	}

	const live = toLiveState(fetched.data);
	return {
		data: { ...live, outputs: { ...live.outputs, assetId: asRobloxAssetId(fetched.data.id) } },
		success: true,
	};
}

async function listGamePassesAsync(
	deps: GamePassDriverDeps,
	options: RequestOptions | undefined,
): Promise<Result<ReadonlyMap<RobloxAssetId, ResourceLiveState<"gamePass">>, OpenCloudError>> {
	const passes = new Map<RobloxAssetId, ResourceLiveState<"gamePass">>();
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

		for (const pass of listed.data.items) {
			passes.set(asRobloxAssetId(pass.id), toLiveState(pass));
		}

		pageToken = listed.data.nextPageToken;
	} while (pageToken !== undefined && pageToken !== "");
	return { data: passes, success: true };
}

function toCurrentState(
	desired: GamePassDesiredState,
	{ id, iconAssetId, isManagedPricingEnabled }: GamePass,
): Result<ResourceCurrentState<"gamePass">, OpenCloudError> {
	if (iconAssetId === undefined) {
		return {
			err: new UnexpectedResponseError(
				"Malformed game pass response: iconAssetId missing after icon upload",
				{ statusCode: 200 },
			),
			success: false,
		};
	}

	return {
		data: {
			...desired,
			isManagedPricingEnabled,
			outputs: {
				assetId: asRobloxAssetId(id),
				iconAssetIds: { "en-us": asRobloxAssetId(iconAssetId) },
			},
		},
		success: true,
	};
}

async function createGamePassAsync(
	dependencies: GamePassDriverDeps,
	{
		context,
		desired,
	}: {
		readonly context: ResourceApplyContext | undefined;
		readonly desired: GamePassDesiredState;
	},
): Promise<Result<ResourceCurrentState<"gamePass">, OpenCloudError>> {
	const result = await dependencies.client.create(
		{
			name: desired.name,
			description: desired.description,
			...(desired.icon === undefined
				? {}
				: { imageFile: await dependencies.readFile(desired.icon["en-us"]) }),
			universeId: dependencies.universeId,
			...derivePriceFields(desired),
			isManagedPricingEnabled: desired.isManagedPricingEnabled ?? false,
		},
		createRequestOptions(context),
	);
	if (!result.success) {
		return { err: classifyGamePassOnSaleLimit(result.err), success: false };
	}

	return toCurrentState(desired, result.data);
}

async function resolveUpdatedStateAsync(
	dependencies: GamePassDriverDeps,
	{
		context,
		current,
		desired,
		hasIconChanged,
	}: {
		readonly context: ResourceApplyContext | undefined;
		readonly current: ResourceCurrentState<"gamePass">;
		readonly desired: GamePassDesiredState;
		readonly hasIconChanged: boolean;
	},
): Promise<Result<ResourceCurrentState<"gamePass">, OpenCloudError>> {
	if (!hasIconChanged) {
		return { data: { ...desired, outputs: current.outputs }, success: true };
	}

	const fetched = await dependencies.client.get(
		{ gamePassId: current.outputs.assetId, universeId: dependencies.universeId },
		applyRequestOptions(context),
	);
	if (!fetched.success) {
		return fetched;
	}

	return toCurrentState(desired, fetched.data);
}

async function updateGamePassAsync(
	dependencies: GamePassDriverDeps,
	{
		context,
		current,
		desired,
	}: {
		readonly context: ResourceApplyContext | undefined;
		readonly current: ResourceCurrentState<"gamePass">;
		readonly desired: GamePassDesiredState;
	},
): Promise<Result<ResourceCurrentState<"gamePass">, OpenCloudError>> {
	const { icon } = desired;
	const hasIconChanged =
		icon !== undefined &&
		(context?.forceIconUpload === true ||
			shouldReuploadIcon(current.iconFileHashes, desired.iconFileHashes));
	const imageFile = hasIconChanged ? await dependencies.readFile(icon["en-us"]) : undefined;

	const result = await dependencies.client.update(
		{
			name: desired.name,
			description: desired.description,
			gamePassId: current.outputs.assetId,
			universeId: dependencies.universeId,
			...derivePriceFields(desired),
			isManagedPricingEnabled: desired.isManagedPricingEnabled ?? false,
			...(imageFile !== undefined ? { imageFile } : {}),
		},
		applyRequestOptions(context),
	);
	if (!result.success) {
		return { err: classifyGamePassOnSaleLimit(result.err), success: false };
	}

	return resolveUpdatedStateAsync(dependencies, { context, current, desired, hasIconChanged });
}

async function retireIconsAsync(
	dependencies: GamePassDriverDeps,
	{
		current,
		options,
	}: {
		readonly current: ResourceCurrentState<"gamePass">;
		readonly options: RequestOptions | undefined;
	},
): Promise<Result<undefined, OpenCloudError>> {
	for (const locale of Object.keys(current.outputs.iconAssetIds)) {
		const languageCode = isRobloxLocalizationKey(locale) ? locale : locale.replaceAll("-", "_");
		if (!isRobloxLocalizationKey(languageCode)) {
			return {
				err: new OpenCloudError(
					`Cannot retire game pass '${current.key}': unsupported icon locale '${locale}'.`,
				),
				success: false,
			};
		}

		const uploaded = await dependencies.client.localization.uploadIcon(
			{
				gamePassId: current.outputs.assetId,
				image: new Uint8Array(REDACTED_ICON_BYTES),
				languageCode,
			},
			options,
		);
		if (!uploaded.success) {
			return uploaded;
		}
	}

	return { data: undefined, success: true };
}

async function retireGamePassAsync(
	dependencies: GamePassDriverDeps,
	{
		context,
		current,
		now,
	}: {
		readonly context: ResourceApplyContext | undefined;
		readonly current: ResourceCurrentState<"gamePass">;
		readonly now: Date;
	},
): Promise<Result<undefined, OpenCloudError>> {
	const options = applyRequestOptions(context);
	const updated = await dependencies.client.update(
		{
			...retiredListing(now),
			gamePassId: current.outputs.assetId,
			universeId: dependencies.universeId,
		},
		options,
	);
	if (!updated.success) {
		return updated;
	}

	return retireIconsAsync(dependencies, { current, options });
}
