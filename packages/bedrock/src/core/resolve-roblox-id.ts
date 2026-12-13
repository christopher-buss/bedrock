import type { RobloxAssetId } from "../types/ids.ts";
import type { PlaceOutputs, ResourceCurrentState, UniverseOutputs } from "./resources.ts";

/**
 * Entry that may name a place ID: Desired state, config, or a saved place.
 *
 * @template T - ID type the entry carries.
 */
interface PlaceIdSource<T extends string> {
	/** Place ID the entry names, if any. */
	readonly placeId?: T | undefined;
}

/** Saved place whose Outputs may record the place ID Roblox assigned. */
interface PlaceIdOutputs {
	/** Outputs of the saved place. */
	readonly outputs: PlaceOutputs;
}

/**
 * Entry that may name a universe ID: Desired state, config, or a saved
 * universe.
 *
 * @template T - ID type the entry carries.
 */
interface UniverseIdSource<T extends string> {
	/** Universe ID the entry names, if any. */
	readonly universeId?: T | undefined;
}

/** Saved universe whose Outputs may record the universe ID Roblox assigned. */
interface UniverseIdOutputs {
	/** Outputs of the saved universe. */
	readonly outputs: UniverseOutputs;
}

/**
 * ID a resolver returns: the entry's own ID type, an Outputs ID, or none.
 *
 * @template T - ID type the entry carries.
 */
type ResolvedId<T extends string> = RobloxAssetId | T | undefined;

/**
 * Roblox ID of a place: the ID its Desired state names, else the ID recorded
 * in its Outputs.
 *
 * @template T - ID type the entry carries.
 * @param desired - Any entry that can name a `placeId`: Desired state, a
 *   config entry, or a saved place itself.
 * @param current - Saved place whose Outputs may hold the ID.
 * @returns The place ID, or `undefined` when neither source holds one.
 */
export function resolvePlaceId<T extends string>(
	desired: Required<PlaceIdSource<T>>,
	current?: PlaceIdOutputs,
): T;
export function resolvePlaceId<T extends string = RobloxAssetId>(
	desired: PlaceIdSource<T> | undefined,
	current?: PlaceIdOutputs,
): ResolvedId<T>;
export function resolvePlaceId<T extends string>(
	desired: PlaceIdSource<T> | undefined,
	current?: PlaceIdOutputs,
): ResolvedId<T> {
	return desired?.placeId ?? current?.outputs.placeId;
}

/**
 * Roblox ID of the universe: the ID its Desired state names, else the ID
 * recorded in its Outputs.
 *
 * @template T - ID type the entry carries.
 * @param desired - Any entry that can name a `universeId`: Desired state, a
 *   config entry, or a saved universe itself.
 * @param current - Saved universe whose Outputs may hold the ID.
 * @returns The universe ID, or `undefined` when neither source holds one.
 */
export function resolveUniverseId<T extends string>(
	desired: Required<UniverseIdSource<T>>,
	current?: UniverseIdOutputs,
): T;
export function resolveUniverseId<T extends string = RobloxAssetId>(
	desired: undefined | UniverseIdSource<T>,
	current?: UniverseIdOutputs,
): ResolvedId<T>;
export function resolveUniverseId<T extends string>(
	desired: undefined | UniverseIdSource<T>,
	current?: UniverseIdOutputs,
): ResolvedId<T> {
	return desired?.universeId ?? current?.outputs.universeId;
}

/**
 * Roblox ID of a place State tracks. State records one for every place: the
 * ID the config names for an adopted place, the Output for a provisioned one.
 *
 * @param place - Current state of a place, from State or an apply.
 * @returns The adopted ID, else the provisioned one.
 * @throws {Error} When State records no ID, which only a damaged State file
 *   can cause.
 */
export function savedPlaceId(place: ResourceCurrentState<"place">): RobloxAssetId {
	const placeId = resolvePlaceId(place, place);
	if (placeId === undefined) {
		throw new Error(`State records no Roblox ID for place '${place.key}'`);
	}

	return placeId;
}

/**
 * Roblox ID of the universe State tracks: the ID the config names for an
 * adopted universe, else the Output recorded for a provisioned one.
 *
 * @param universe - Current state of the universe, from State or an apply.
 * @returns The adopted ID, else the provisioned one.
 * @throws {Error} When State records no ID, which only a damaged State file
 *   can cause.
 */
export function savedUniverseId(universe: ResourceCurrentState<"universe">): RobloxAssetId {
	const universeId = resolveUniverseId(universe, universe);
	if (universeId === undefined) {
		throw new Error("State records no Roblox ID for the universe");
	}

	return universeId;
}

/**
 * Universe ID a resolved config entry or Desired state names. Deploy writes
 * the ID of a provisioned universe into the resolved config before any
 * stage that reads it runs, so every universe it deploys names one.
 *
 * @template T - ID type the entry carries.
 * @param entry - The resolved universe entry or its Desired state.
 * @returns The ID the entry names.
 * @throws {Error} When the entry names no ID, which means a stage ran before
 *   the universe was provisioned.
 */
export function requireUniverseId<T extends string>({ universeId }: UniverseIdSource<T>): T {
	if (universeId === undefined) {
		throw new Error("The universe names no universeId; it must be provisioned first");
	}

	return universeId;
}
