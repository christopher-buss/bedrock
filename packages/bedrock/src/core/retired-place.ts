import type { ResourceKey } from "../types/ids.ts";
import type { ResourceCurrentState, ResourceKind } from "./resources.ts";

/** Report text for a retired place that Open Cloud cannot delete. */
export const RETIRED_PLACE_STAYS_LIVE =
	"the place stays live on Roblox: Open Cloud cannot delete it";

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
 * Whether a retired resource stays live on Roblox after its retirement: a
 * provisioned place, which Open Cloud can hide but not delete.
 *
 * @param current - Current state of the retired resource.
 * @returns `true` for a provisioned place.
 */
export function isRetiredStillLive(
	current: ResourceCurrentState<Exclude<ResourceKind, "universe">>,
): boolean {
	return current.kind === "place" && isProvisionedPlace(current);
}

/**
 * Name a retired provisioned place takes on Roblox.
 *
 * @param key - Resource Key of the place.
 * @returns `[Retired] <Key>`.
 */
export function retiredPlaceName(key: ResourceKey): string {
	return `[Retired] ${key}`;
}
