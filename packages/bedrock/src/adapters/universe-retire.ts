import { OpenCloudError, type RequestOptions, type Result } from "@bedrock-rbx/ocale";
import type { AssetsClient } from "@bedrock-rbx/ocale/assets";
import type { PlacesClient } from "@bedrock-rbx/ocale/places";
import type { UniversesClient } from "@bedrock-rbx/ocale/universes";

import { savedUniverseId } from "../core/resolve-roblox-id.ts";
import type { ResourceCurrentState } from "../core/resources.ts";
import { isProvisionedUniverse, retiredPlaceName } from "../core/retired-place.ts";
import { UNIVERSE_REMOVAL_UNAVAILABLE } from "../core/retirement-refusals.ts";

/** Clients a universe retirement reaches. */
export interface UniverseRetireDeps {
	/** Assets client that removes the experience icon. */
	readonly icon?: { readonly assets: AssetsClient };
	/** Places client that renames the root place. */
	readonly places: PlacesClient;
	/** Universes client that sets the universe private. */
	readonly universes: UniversesClient;
}

/** A universe retirement: the saved universe and the options of every call. */
export interface UniverseRetirement {
	/** Current state of the retired universe, from State. */
	readonly current: ResourceCurrentState<"universe">;
	/** Request options of every call. */
	readonly options: RequestOptions | undefined;
}

/**
 * Hide a retired provisioned universe as far as Open Cloud allows: set it
 * private, which also deactivates it, remove the experience icon, then rename
 * the root place `[Retired] <Key>`. An adopted universe is refused. Any failed
 * step returns the failure, so State keeps the universe and the next run
 * retries.
 *
 * @param deps - Injected clients.
 * @param retirement - The retired universe and the request options.
 * @returns `Ok` once every step succeeds, or the first failure.
 */
export async function retireUniverseAsync(
	deps: UniverseRetireDeps,
	{ current, options }: UniverseRetirement,
): Promise<Result<undefined, OpenCloudError>> {
	const assets = retiredIconAssets(deps, current);
	if (!assets.success) {
		return assets;
	}

	const universeId = savedUniverseId(current);
	const { rootPlaceId } = current.outputs;
	const hidden = await deps.universes.deactivate({ universeId }, options);
	if (!hidden.success) {
		return hidden;
	}

	const unset = await assets.data.updateIcon(
		{ assetId: rootPlaceId, iconAssetId: undefined },
		options,
	);
	if (!unset.success) {
		return unset;
	}

	const renamed = await deps.places.update(
		{ displayName: retiredPlaceName(current.key), placeId: rootPlaceId, universeId },
		options,
	);
	return renamed.success ? { data: undefined, success: true } : renamed;
}

/**
 * The assets client that removes the experience icon of a retired universe.
 * An adopted universe is refused before any request.
 *
 * @param deps - Injected clients of the universe driver.
 * @param current - Current state of the retired universe.
 * @returns `Ok` with the assets client, or why the retirement cannot run.
 */
function retiredIconAssets(
	{ icon }: UniverseRetireDeps,
	current: ResourceCurrentState<"universe">,
): Result<AssetsClient, OpenCloudError> {
	if (!isProvisionedUniverse(current)) {
		return { err: new OpenCloudError(UNIVERSE_REMOVAL_UNAVAILABLE), success: false };
	}

	return icon === undefined
		? {
				err: new OpenCloudError(
					"Universe driver needs an assets client to remove the icon of a retired universe",
				),
				success: false,
			}
		: { data: icon.assets, success: true };
}
