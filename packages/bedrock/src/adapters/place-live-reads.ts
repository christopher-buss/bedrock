import {
	ApiError,
	type OpenCloudError,
	type RequestOptions,
	type Result,
} from "@bedrock-rbx/ocale";
import type { AssetsClient } from "@bedrock-rbx/ocale/assets";
import type { PlacesClient } from "@bedrock-rbx/ocale/places";

import type { ResourceLiveState } from "../core/live-state.ts";
import { asRobloxAssetId, type RobloxAssetId } from "../types/ids.ts";
import { readLiveIconOutputsAsync } from "./asset-icon.ts";

/** Clients and universe a live read of places needs. */
export interface PlaceLiveReadDeps {
	/** Assets client that reads place icons; absent skips icon reads. */
	readonly assets: AssetsClient | undefined;
	/** Places client that lists and reads places. */
	readonly client: PlacesClient;
	/** Request options of each request, if any. */
	readonly options?: RequestOptions | undefined;
	/** Universe whose places are read. */
	readonly universeId: RobloxAssetId;
}

/**
 * Read one place live. A place Roblox no longer has reads as `undefined`.
 *
 * @param deps - Clients and universe of the read.
 * @param placeId - Place to read.
 * @returns `Ok` with the live state or `undefined`, or the read failure.
 */
export async function readPlaceAsync(
	deps: PlaceLiveReadDeps,
	placeId: string,
): Promise<Result<ResourceLiveState<"place"> | undefined, OpenCloudError>> {
	const result = await deps.client.get({ placeId, universeId: deps.universeId }, deps.options);
	if (!result.success) {
		return result.err instanceof ApiError && result.err.statusCode === 404
			? { data: undefined, success: true }
			: result;
	}

	return {
		data: {
			description: result.data.description,
			displayName: result.data.displayName,
			kind: "place",
			outputs: await readLiveIconOutputsAsync(deps.assets, {
				options: deps.options,
				placeId,
			}),
			serverSize: result.data.serverSize,
		},
		success: true,
	};
}

/**
 * Read every place of the universe live, page by page.
 *
 * @param deps - Clients and universe of the read.
 * @returns `Ok` with the live places by ID, or the first failure.
 */
export async function listPlacesAsync(
	deps: PlaceLiveReadDeps,
): Promise<Result<ReadonlyMap<RobloxAssetId, ResourceLiveState<"place">>, OpenCloudError>> {
	const ids: Array<RobloxAssetId> = [];
	let pageToken: string | undefined;
	do {
		const listed = await deps.client.list(
			{
				universeId: deps.universeId,
				...(pageToken === undefined ? {} : { pageToken }),
			},
			deps.options,
		);
		if (!listed.success) {
			return listed;
		}

		ids.push(...listed.data.items.map(({ id }) => asRobloxAssetId(id)));
		pageToken = listed.data.nextPageToken;
	} while (pageToken !== undefined);

	const places = new Map<RobloxAssetId, ResourceLiveState<"place">>();
	for (const id of ids) {
		const read = await readPlaceAsync(deps, id);
		if (!read.success) {
			return read;
		}

		if (read.data !== undefined) {
			places.set(id, read.data);
		}
	}

	return { data: places, success: true };
}
