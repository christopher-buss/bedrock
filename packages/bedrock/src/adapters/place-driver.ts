import { ApiError, OpenCloudError, type RequestOptions, type Result } from "@bedrock-rbx/ocale";
import type { AssetsClient } from "@bedrock-rbx/ocale/assets";
import type { PlacesClient } from "@bedrock-rbx/ocale/places";
import type { UniverseOwner, UniversesClient } from "@bedrock-rbx/ocale/universes";

import {
	changedPlaceMetadata,
	isPlaceIconChanged,
	isPlaceIconForgotten,
	isPlaceIconImageChanged,
} from "../core/kinds/place.ts";
import { withRedactedIcon } from "../core/redacted-icon.ts";
import { resolvePlaceId, savedPlaceId } from "../core/resolve-roblox-id.ts";
import type { PlaceDesiredState, PlaceOutputs, ResourceCurrentState } from "../core/resources.ts";
import { retiredResourceName } from "../core/retired-resource-name.ts";
import { rootPlaceRetirementRefusal } from "../core/retirement-refusals.ts";
import { DEFAULT_TEMPLATE_PLACE_ID } from "../core/template-place.ts";
import type { ResourceApplyContext, ResourceDriver } from "../ports/resource-driver.ts";
import { asRobloxAssetId, type RobloxAssetId } from "../types/ids.ts";
import { reconcileAssetIconAsync, recordedImageInputs, setAssetIconAsync } from "./asset-icon.ts";
import { applyRequestOptions, createRequestOptions } from "./create-request-options.ts";
import { liveIconReader, placeIconOutputs } from "./live-icon-outputs.ts";
import { listPlacesAsync, type PlaceLiveReadDeps, readPlaceAsync } from "./place-live-reads.ts";

/**
 * Dependencies of `createPlaceDriver`. `universeId` is captured at
 * construction time (matching `GamePassDriverDeps`) so each driver instance
 * is bound to a single universe; multi-universe deploys construct one driver
 * per universe. `readFile` is injected because `diff` operates on file hashes
 * while the driver is the only place that needs the raw bytes.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type { HttpClient } from "@bedrock-rbx/ocale";
 * import { PlacesClient } from "@bedrock-rbx/ocale/places";
 * import { asRobloxAssetId, type PlaceDriverDeps } from "@bedrock-rbx/core";
 *
 * const httpClient: HttpClient = {
 *     async request() {
 *         return { data: { body: {}, headers: {}, status: 200 }, success: true };
 *     },
 * };
 *
 * const deps: PlaceDriverDeps = {
 *     client: new PlacesClient({
 *         credential: { apiKey: "rbx-your-key", kind: "apiKey" },
 *         httpClient,
 *         sleep: async () => {},
 *     }),
 *     readFile: async () => new Uint8Array(),
 *     universeId: asRobloxAssetId("1234567890"),
 * };
 *
 * expect(deps.universeId).toBe("1234567890");
 * ```
 */
export interface PlaceDriverDeps {
	/** Configured places client from `@bedrock-rbx/ocale/places`. */
	readonly client: PlacesClient;
	/**
	 * Assets client that uploads and sets the place icon, and universes
	 * client that reads the universe owner the image is created as. A place
	 * that declares `icon` fails without them.
	 * @since 0.5.2
	 */
	readonly icon?: {
		/** Configured assets client from `@bedrock-rbx/ocale/assets`. */
		readonly assets: AssetsClient;
		/** Configured universes client from `@bedrock-rbx/ocale/universes`. */
		readonly universes: UniversesClient;
	};
	/**
	 * Reads place-file bytes for upload; rejections propagate out of the
	 * driver.
	 */
	readonly readFile: (path: string) => Promise<Uint8Array>;
	/** Universe that owns every place this driver publishes. */
	readonly universeId: RobloxAssetId;
}

interface PublishInputs {
	readonly artifact: Uint8Array | undefined;
	readonly context: ResourceApplyContext | undefined;
	readonly current: ResourceCurrentState<"place"> | undefined;
	readonly desired: PlaceDesiredState;
	readonly options: RequestOptions | undefined;
	/** Roblox ID of the place every call addresses. */
	readonly placeId: RobloxAssetId;
}

/**
 * Wraps {@link PlacesClient} as a `ResourceDriver<"place">`. `create` and
 * `update` share one publish helper. A `create` for a place that names no
 * `placeId` first creates the place by copying its `templatePlaceId`
 * (Roblox's Baseplate when absent) and records the new ID in
 * `outputs.placeId`; an adopted place is published to the ID it names.
 *
 * Format is detected from the file extension (`.rbxl` → binary,
 * `.rbxlx` → XML); any other extension returns an `ApiError`-backed failure
 * without hitting the network.
 *
 * A place that declares no `filePath` is config-only: the driver skips the
 * publish entirely (no file read, no version) and issues just the metadata
 * `PATCH`.
 * Metadata-only updates also retain the published version when the file hash,
 * path and adopted place ID are unchanged. Explicit artifact bytes still
 * request publication.
 *
 * `read` (since unreleased) returns display name, description and server size.
 * `list` (since unreleased) pages through the universe's places, then reads
 * each one, because the list carries no server size.
 * File paths, hashes and published versions are unreadable and stay absent.
 * A missing place returns `Ok(undefined)`; other read failures are retained.
 *
 * @since 0.1.0
 *
 * @param deps - Injected ocale client, file reader, and owning universe.
 * @returns A driver indexable by `"place"` in a `DriverRegistry`.
 * @throws Whatever `deps.readFile` rejects with.
 *
 * @example
 *
 * ```ts
 * import type { HttpClient } from "@bedrock-rbx/ocale";
 * import { PlacesClient } from "@bedrock-rbx/ocale/places";
 * import {
 *     asResourceKey,
 *     asRobloxAssetId,
 *     asSha256Hex,
 *     createPlaceDriver,
 * } from "@bedrock-rbx/core";
 * import { validPlaceBody } from "@bedrock-rbx/ocale/testing";
 *
 * const httpClient: HttpClient = {
 *     async request(request) {
 *         return {
 *             data: { body: request.method === "GET" ? validPlaceBody({ displayName: "Lobby" }) : { versionNumber: 1 }, headers: {}, status: 200 },
 *             success: true,
 *         };
 *     },
 * };
 *
 * const driver = createPlaceDriver({
 *     client: new PlacesClient({
 *         credential: { apiKey: "rbx-your-key", kind: "apiKey" },
 *         httpClient,
 *         sleep: async () => {},
 *     }),
 *     readFile: async () =>
 *         new Uint8Array([
 *             0x3c, 0x72, 0x6f, 0x62, 0x6c, 0x6f, 0x78, 0x21, 0x89, 0xff, 0x0d, 0x0a, 0x1a,
 *             0x0a,
 *         ]),
 *     universeId: asRobloxAssetId("1234567890"),
 * });
 *
 * return driver
 *     .create({
 *         description: undefined,
 *         displayName: undefined,
 *         fileHash: asSha256Hex(
 *             "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *         ),
 *         filePath: "places/start.rbxl",
 *         key: asResourceKey("start-place"),
 *         kind: "place",
 *         placeId: asRobloxAssetId("4711"),
 *         serverSize: undefined,
 *     })
 *     .then(async (result) => {
 *         expect(result.success).toBeTrue();
 *         if (result.success) {
 *             expect(result.data.outputs.versionNumber).toBe(1);
 *         }
 *         const live = await driver.read!(asRobloxAssetId("4711"));
 *         expect(live.success).toBeTrue();
 *         if (live.success) {
 *             expect(live.data?.displayName).toBe("Lobby");
 *             expect(live.data).not.toHaveProperty("fileHash");
 *             expect(live.data?.outputs).toEqual({});
 *         }
 *     });
 * ```
 */
export function createPlaceDriver(deps: PlaceDriverDeps): ResourceDriver<"place"> {
	return {
		async create(desired, context) {
			const placeId = await createdPlaceIdAsync(deps, { context, desired });
			if (!placeId.success) {
				return placeId;
			}

			return publishPlaceAsync(
				deps,
				publishInputs({ context, current: undefined, desired, placeId: placeId.data }),
			);
		},
		async list() {
			return listPlacesAsync(liveReadDeps(deps));
		},
		...liveIconReader<"place">(deps.icon?.assets),
		async read(placeId) {
			return readPlaceAsync(liveReadDeps(deps), placeId);
		},
		async retire(current, context) {
			return retirePlaceAsync(deps, { context, current });
		},
		// eslint-disable-next-line better-max-params/better-max-params -- signature is fixed by the ResourceDriver.update port contract (current, desired, context).
		async update(current, desired, context) {
			const placeId = desired.placeId ?? savedPlaceId(current);
			return publishPlaceAsync(deps, publishInputs({ context, current, desired, placeId }));
		},
	};
}

function liveReadDeps({ client, icon, universeId }: PlaceDriverDeps): PlaceLiveReadDeps {
	return { assets: icon?.assets, client, universeId };
}

function publishInputs({
	context,
	current,
	desired,
	placeId,
}: Pick<PublishInputs, "context" | "current" | "desired" | "placeId">): PublishInputs {
	return {
		artifact: context?.artifact,
		context,
		current,
		desired,
		options: applyRequestOptions(context),
		placeId,
	};
}

/**
 * The place a create addresses: the one the config adopts, or a new place
 * copied from the template when the config names none.
 *
 * @param deps - Injected ocale client and universe.
 * @param inputs - The desired state and the apply context of the create.
 * @returns `Ok` with the place ID, or the create failure.
 */
async function createdPlaceIdAsync(
	{ client, universeId }: PlaceDriverDeps,
	{
		context,
		desired,
	}: {
		readonly context: ResourceApplyContext | undefined;
		readonly desired: PlaceDesiredState;
	},
): Promise<Result<RobloxAssetId, OpenCloudError>> {
	if (desired.placeId !== undefined) {
		return { data: desired.placeId, success: true };
	}

	const created = await client.create(
		{ templatePlaceId: desired.templatePlaceId ?? DEFAULT_TEMPLATE_PLACE_ID, universeId },
		createRequestOptions(context),
	);
	return created.success
		? { data: asRobloxAssetId(created.data.placeId), success: true }
		: created;
}

async function retirePlaceAsync(
	dependencies: PlaceDriverDeps,
	{
		context,
		current,
	}: {
		readonly context: ResourceApplyContext | undefined;
		readonly current: ResourceCurrentState<"place">;
	},
): Promise<Result<undefined, OpenCloudError>> {
	const options = applyRequestOptions(context);
	const placeId = savedPlaceId(current);
	const place = await dependencies.client.get(
		{ placeId, universeId: dependencies.universeId },
		options,
	);
	if (!place.success) {
		return place;
	}

	if (place.data.root) {
		return {
			err: new OpenCloudError(rootPlaceRetirementRefusal(current.key, placeId)),
			success: false,
		};
	}

	const updated = await dependencies.client.update(
		{
			description: "",
			displayName: retiredResourceName(new Date()),
			placeId,
			serverSize: 1,
			universeId: dependencies.universeId,
		},
		options,
	);
	return updated.success ? { data: undefined, success: true } : updated;
}

function detectFormat(filePath: string): "rbxl" | "rbxlx" | undefined {
	if (filePath.endsWith(".rbxlx")) {
		return "rbxlx";
	}

	if (filePath.endsWith(".rbxl")) {
		return "rbxl";
	}

	return undefined;
}

async function publishVersionAsync(
	dependencies: PlaceDriverDeps,
	{
		artifact,
		filePath,
		options,
		placeId,
	}: {
		readonly artifact: Uint8Array | undefined;
		readonly filePath: string;
		readonly options: RequestOptions | undefined;
		readonly placeId: RobloxAssetId;
	},
): Promise<Result<PlaceOutputs, OpenCloudError>> {
	const format = detectFormat(filePath);
	if (format === undefined) {
		return {
			err: new ApiError(
				`Unsupported place file extension for ${filePath}; expected .rbxl or .rbxlx`,
				{ statusCode: 0 },
			),
			success: false,
		};
	}

	const body = artifact ?? (await dependencies.readFile(filePath));
	return dependencies.client.publish(
		{
			// Narrows `Uint8Array<ArrayBufferLike>` to `Uint8Array<ArrayBuffer>`
			// so the ocale wire type rejects SharedArrayBuffer at the call site.
			body: Uint8Array.from(body),
			format,
			placeId,
			universeId: dependencies.universeId,
		},
		options,
	);
}

function isIconChangedOrRestored({
	context,
	current,
	desired,
}: Pick<PublishInputs, "context" | "current" | "desired">): boolean {
	return context?.forceIconUpload === true || isPlaceIconChanged(desired, current);
}

function isMetadataOnlyUpdate(inputs: PublishInputs): boolean {
	const { current, desired } = inputs;
	return (
		current !== undefined &&
		current.fileHash === desired.fileHash &&
		current.filePath === desired.filePath &&
		resolvePlaceId(current, current) === resolvePlaceId(desired, current) &&
		(Object.keys(changedPlaceMetadata(desired, current)).length > 0 ||
			isIconChangedOrRestored(inputs) ||
			isPlaceIconForgotten(desired, current))
	);
}

/**
 * A publication returns a fresh version number. Metadata-only updates retain
 * the last-known outputs, including when the place declares an unchanged file.
 * A config-only place that has never published carries `versionNumber:
 * undefined`.
 *
 * @param dependencies - Injected ocale client, file reader, and universe.
 * @param inputs - The artifact, the last-known state, and the desired state.
 * @returns `Ok` with the outputs to record, or the publish failure.
 */
async function resolveOutputsAsync(
	dependencies: PlaceDriverDeps,
	inputs: PublishInputs,
): Promise<Result<PlaceOutputs, OpenCloudError>> {
	const { artifact, current, desired, options, placeId } = inputs;
	const { filePath } = desired;
	if (filePath === undefined || (artifact === undefined && isMetadataOnlyUpdate(inputs))) {
		return { data: current?.outputs ?? { versionNumber: undefined }, success: true };
	}

	return publishVersionAsync(dependencies, { artifact, filePath, options, placeId });
}

async function readOwnerAsync(
	universes: UniversesClient,
	{ options, universeId }: { options: RequestOptions | undefined; universeId: RobloxAssetId },
): Promise<Result<UniverseOwner, OpenCloudError>> {
	const universe = await universes.get({ universeId }, options);
	return universe.success ? { data: universe.data.owner, success: true } : universe;
}

async function reconcilePlaceIconAsync(
	{ icon, readFile, universeId }: PlaceDriverDeps,
	{ context, current, desired, options, placeId }: PublishInputs,
): Promise<Result<Pick<PlaceOutputs, "iconAssetIds">, OpenCloudError>> {
	const recorded = current?.outputs.iconAssetIds;
	const isImageChanged = isPlaceIconImageChanged(desired, current);
	return reconcileAssetIconAsync({
		deps: icon,
		isChanged: isPlaceIconChanged(desired, current) || context?.forceIconUpload === true,
		missingDeps: `Place driver needs an assets client and a universes client to set the icon of '${desired.key}'`,
		recorded: recorded === undefined || !("icon" in desired) ? {} : { iconAssetIds: recorded },
		set: async ({ assets, universes }) => {
			return setAssetIconAsync(
				{ assets, readFile: withRedactedIcon(readFile) },
				{
					icon: desired.icon,
					label: "Place icon",
					...recordedImageInputs(recorded, {
						hashes: desired.iconFileHashes,
						isImageChanged,
					}),
					onPendingModeration: context?.onIconPendingModeration,
					options,
					owner: async () => readOwnerAsync(universes, { options, universeId }),
					placeId,
				},
			);
		},
		toOutputs: placeIconOutputs,
	});
}

/**
 * The Current state to record after a create or update. A provisioned place
 * keeps its ID in Outputs; the template is read only by the create, so State
 * never records it.
 *
 * @param inputs - The desired state and the place ID the calls addressed.
 * @param outputs - Published outputs merged with the reconciled icon.
 * @returns The Current state of the place.
 */
function trackedPlace(
	{ desired, placeId }: Pick<PublishInputs, "desired" | "placeId">,
	{ placeId: _recorded, ...outputs }: PlaceOutputs,
): ResourceCurrentState<"place"> {
	const { templatePlaceId: _template, ...tracked } = desired;
	return {
		...tracked,
		outputs: { ...outputs, ...(desired.placeId === undefined ? { placeId } : {}) },
	};
}

async function publishPlaceAsync(
	dependencies: PlaceDriverDeps,
	inputs: PublishInputs,
): Promise<Result<ResourceCurrentState<"place">, OpenCloudError>> {
	const { current, desired, options, placeId } = inputs;
	const outputs = await resolveOutputsAsync(dependencies, inputs);
	if (!outputs.success) {
		return outputs;
	}

	const metadata = changedPlaceMetadata(desired, current);
	if (Object.keys(metadata).length > 0) {
		const metadataResult = await dependencies.client.update(
			{ ...metadata, placeId, universeId: dependencies.universeId },
			options,
		);
		if (!metadataResult.success) {
			return metadataResult;
		}
	}

	const icon = await reconcilePlaceIconAsync(dependencies, inputs);
	if (!icon.success) {
		return icon;
	}

	const { iconAssetIds: _recorded, ...published } = outputs.data;
	return { data: trackedPlace(inputs, { ...published, ...icon.data }), success: true };
}
