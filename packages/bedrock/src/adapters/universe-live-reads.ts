import { ApiError, type OpenCloudError, type Result } from "@bedrock-rbx/ocale";
import type { AssetsClient } from "@bedrock-rbx/ocale/assets";
import type { Universe, UniverseOwner, UniversesClient } from "@bedrock-rbx/ocale/universes";

import type { ResourceLiveState } from "../core/live-state.ts";
import { SOCIAL_LINK_FIELDS } from "../core/resources.ts";
import type { ResourceDriver } from "../ports/resource-driver.ts";
import { asRobloxAssetId } from "../types/ids.ts";
import { readLiveIconOutputsAsync } from "./asset-icon.ts";

/** Clients a live read of the universe needs. */
export interface UniverseLiveReadDeps {
	/**
	 * Assets client that reads the experience icon; absent skips icon reads.
	 */
	readonly icon?: undefined | { readonly assets: AssetsClient };
	/** Universes client that reads the universe. */
	readonly universes: UniversesClient;
}

/**
 * Build the universe Driver method that reads who owns a live universe.
 *
 * @param universes - The client that reads the universe.
 * @returns The `readOwner` method of the universe Driver.
 */
export function universeOwnerReader(
	universes: Pick<UniversesClient, "get">,
): Pick<ResourceDriver<"universe">, "readOwner"> {
	async function readOwnerAsync(
		universeId: string,
	): Promise<Result<UniverseOwner, OpenCloudError>> {
		const result = await universes.get({ universeId });
		return result.success ? { data: result.data.owner, success: true } : result;
	}

	return { readOwner: readOwnerAsync };
}

/**
 * Read the universe live. A universe Roblox no longer has reads as
 * `undefined`.
 *
 * @param deps - Clients of the read.
 * @param universeId - Universe to read.
 * @returns `Ok` with the live state or `undefined`, or the read failure.
 */
export async function readUniverseAsync(
	deps: UniverseLiveReadDeps,
	universeId: string,
): Promise<Result<ResourceLiveState<"universe"> | undefined, OpenCloudError>> {
	const result = await deps.universes.get({ universeId });
	if (!result.success) {
		return result.err instanceof ApiError && result.err.statusCode === 404
			? { data: undefined, success: true }
			: result;
	}

	const icon = await readLiveIconOutputsAsync(deps.icon?.assets, result.data.rootPlaceId);
	return { data: universeLiveState(result.data, icon), success: true };
}

function universeLiveState(
	universe: Universe,
	icon: Pick<ResourceLiveState<"universe">["outputs"], "iconAssetIds">,
): ResourceLiveState<"universe"> {
	return {
		...(universe.visibility === "unspecified" ? {} : { visibility: universe.visibility }),
		consoleEnabled: universe.consoleEnabled,
		desktopEnabled: universe.desktopEnabled,
		displayName: universe.displayName,
		kind: "universe",
		mobileEnabled: universe.mobileEnabled,
		outputs:
			universe.rootPlaceId === undefined
				? {}
				: { ...icon, rootPlaceId: asRobloxAssetId(universe.rootPlaceId) },
		privateServerPriceRobux: universe.privateServerPriceRobux,
		tabletEnabled: universe.tabletEnabled,
		voiceChatEnabled: universe.voiceChatEnabled,
		vrEnabled: universe.vrEnabled,
		...Object.fromEntries(SOCIAL_LINK_FIELDS.map((field) => [field, universe[field]])),
	};
}
