import type { ResourceKey } from "../types/ids.ts";
import type { ResourceCurrentState, ResourceKind } from "./resources.ts";

/**
 * Report text for a retired item that Open Cloud cannot delete.
 *
 * @param kind - Kind of the retired item: a place or the universe.
 * @returns The note that the item stays live on Roblox.
 */
export function retiredStaysLiveNote(kind: ResourceKind): string {
	const item = kind === "universe" ? "universe" : "place";
	return `the ${item} stays live on Roblox: Open Cloud cannot delete it`;
}

/**
 * Whether bedrock provisioned a tracked place. State keeps the ID of a
 * provisioned place in its Outputs; an adopted place names its own ID.
 *
 * @param place - Current state of a place, from State.
 * @returns `true` when the place names no ID of its own.
 */
export function isProvisionedPlace(place: ResourceCurrentState<"place">): boolean {
	return place.placeId === undefined;
}

/**
 * Whether bedrock provisioned a tracked universe. State keeps the ID of a
 * provisioned universe in its Outputs; an adopted universe names its own ID.
 *
 * @param universe - Current state of the universe, from State.
 * @returns `true` when the universe names no ID of its own.
 */
export function isProvisionedUniverse(universe: ResourceCurrentState<"universe">): boolean {
	return universe.universeId === undefined;
}

/**
 * Whether a retired resource stays live on Roblox after its retirement: a
 * provisioned place or universe, which Open Cloud can hide but not delete.
 *
 * @param current - Current state of the retired resource.
 * @returns `true` for a provisioned place or universe.
 */
export function isRetiredStillLive(current: ResourceCurrentState): boolean {
	if (current.kind === "universe") {
		return isProvisionedUniverse(current);
	}

	return current.kind === "place" && isProvisionedPlace(current);
}

/**
 * Name a retired provisioned place, or the root place of a retired
 * provisioned universe, takes on Roblox.
 *
 * @param key - Resource Key of the retired place or universe.
 * @returns `[Retired] <Key>`.
 */
export function retiredPlaceName(key: ResourceKey): string {
	return `[Retired] ${key}`;
}
