import { asResourceKey, type ResourceKey, type RobloxAssetId } from "../types/ids.ts";
import { savedPlaceId } from "./resolve-roblox-id.ts";
import type { ResourceCurrentState } from "./resources.ts";
import type { ResolvedConfig } from "./schema.ts";

/**
 * Key of the `startPlace` entry when it names no `placeId`. A universe
 * always comes with a root place, so that entry takes the root place and is
 * never created.
 *
 * @param config - The resolved config of the Environment.
 * @returns The start place Key, or `undefined` when the config names no
 *   start place or its entry names its own `placeId`.
 */
export function unboundStartPlaceKey(config: ResolvedConfig): ResourceKey | undefined {
	const key = config.universe?.startPlace;
	return key === undefined || config.places?.[key]?.placeId !== undefined
		? undefined
		: asResourceKey(key);
}

/**
 * The State entry that gives a start place Key the universe's root place as
 * its Output, so the Diff updates that place and never creates one.
 *
 * @param key - Key of the start place entry.
 * @param rootPlaceId - Root place of the universe.
 * @returns The place's Current state, with no field set yet.
 */
export function startPlaceStub(
	key: ResourceKey,
	rootPlaceId: RobloxAssetId,
): ResourceCurrentState<"place"> {
	return {
		key,
		description: undefined,
		displayName: undefined,
		fileHash: undefined,
		filePath: undefined,
		kind: "place",
		outputs: { placeId: rootPlaceId, versionNumber: undefined },
		serverSize: undefined,
	};
}

/**
 * Bind the start place Key to the universe's root place, unless State
 * already tracks a place under that Key or already tracks the root place
 * under another Key.
 *
 * @param resources - The resources State tracks.
 * @param start - Key of the start place entry and the universe's root place.
 * @returns The State entry to record, or `undefined` when nothing is bound.
 */
export function bindStartPlace(
	resources: ReadonlyArray<ResourceCurrentState>,
	{ key, rootPlaceId }: { readonly key: ResourceKey; readonly rootPlaceId: RobloxAssetId },
): ResourceCurrentState<"place"> | undefined {
	const isTaken = resources.some((resource) => {
		return (
			resource.kind === "place" &&
			(resource.key === key || savedPlaceId(resource) === rootPlaceId)
		);
	});
	return isTaken ? undefined : startPlaceStub(key, rootPlaceId);
}
