import { OpenCloudError, type RequestOptions, type Result } from "@bedrock-rbx/ocale";
import type { AssetsClient } from "@bedrock-rbx/ocale/assets";
import type { PlacesClient } from "@bedrock-rbx/ocale/places";

import { savedPlaceId } from "../core/resolve-roblox-id.ts";
import type { ResourceCurrentState } from "../core/resources.ts";
import { isProvisionedPlace, retiredPlaceName } from "../core/retired-place.ts";
import { retiredResourceName } from "../core/retired-resource-name.ts";
import { rootPlaceRetirementRefusal } from "../core/retirement-refusals.ts";
import type { RobloxAssetId } from "../types/ids.ts";
import { retiredIconAssets } from "./retired-icon-assets.ts";

/** Clients and universe a place retirement reaches. */
export interface PlaceRetireDeps {
	/** Configured places client. */
	readonly client: PlacesClient;
	/** Assets client that removes the icon of a provisioned place. */
	readonly icon?: { readonly assets: AssetsClient };
	/** Universe that owns the place. */
	readonly universeId: RobloxAssetId;
}

/** A place retirement: the saved place and the options of every call. */
export interface PlaceRetirement {
	/** Current state of the retired place, from State. */
	readonly current: ResourceCurrentState<"place">;
	/** Request options of every call. */
	readonly options: RequestOptions | undefined;
}

/**
 * Hide a retired place as far as Open Cloud allows. The root place is
 * refused. Every place loses its description and drops to `serverSize` 1.
 * An adopted place takes a timestamped deprecated name; a provisioned place
 * is renamed `[Retired] <Key>` and loses its icon. Any failed step returns
 * the failure, so State keeps the place and the next run retries.
 *
 * @param deps - Injected clients and universe.
 * @param retirement - The retired place and the request options.
 * @returns `Ok` once every step succeeds, or the first failure.
 */
export async function retirePlaceAsync(
	deps: PlaceRetireDeps,
	retirement: PlaceRetirement,
): Promise<Result<undefined, OpenCloudError>> {
	// An adopted place keeps its icon, so it needs no assets client.
	const assets = isProvisionedPlace(retirement.current)
		? retiredIconAssets(deps.icon, {
				driver: "Place",
				item: `retired place '${retirement.current.key}'`,
			})
		: { data: undefined, success: true as const };
	if (!assets.success) {
		return assets;
	}

	const hidden = await hidePlaceAsync(deps, retirement);
	if (!hidden.success || assets.data === undefined) {
		return hidden;
	}

	return assets.data.updateIcon(
		{ assetId: savedPlaceId(retirement.current), iconAssetId: undefined },
		retirement.options,
	);
}

async function hidePlaceAsync(
	{ client, universeId }: PlaceRetireDeps,
	{ current, options }: PlaceRetirement,
): Promise<Result<undefined, OpenCloudError>> {
	const placeId = savedPlaceId(current);
	const place = await client.get({ placeId, universeId }, options);
	if (!place.success) {
		return place;
	}

	if (place.data.root) {
		return {
			err: new OpenCloudError(rootPlaceRetirementRefusal(current.key, placeId)),
			success: false,
		};
	}

	const updated = await client.update(
		{
			description: "",
			displayName: isProvisionedPlace(current)
				? retiredPlaceName(current.key)
				: retiredResourceName(new Date()),
			placeId,
			serverSize: 1,
			universeId,
		},
		options,
	);
	return updated.success ? { data: undefined, success: true } : updated;
}
