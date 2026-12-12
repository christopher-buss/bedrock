import { badgeCreatesIn } from "./capacity-check.ts";
import type { ResourceDesiredInput } from "./flatten.ts";
import type { Operation } from "./operations.ts";
import type { ResourceCurrentState } from "./resources.ts";
import type { ResolvedConfig } from "./schema.ts";
import type { BedrockState, UnconfirmedPaidCreate } from "./state.ts";
import type { UnconfirmedPlaceCreateError } from "./unconfirmed-place-create.ts";

/**
 * Clear the **Unconfirmed paid creates** no create is left for: those the
 * user confirms made no badge, and those of a place config no longer
 * declares (the user removed the entry or gave it a new Key). Other place
 * markers, and the universe marker, stay until an import clears them.
 *
 * @param state - Saved State of the Environment.
 * @param inputs - The effective config, and the Keys the user confirms
 *   Roblox made no badge for.
 * @returns State without those markers.
 */
export function withoutClearedMarkers(
	state: BedrockState | undefined,
	{
		config,
		confirmNoBadge,
	}: {
		readonly config: Pick<ResolvedConfig, "places">;
		readonly confirmNoBadge?: ReadonlyArray<string> | undefined;
	},
): BedrockState | undefined {
	if (state?.unconfirmedPaidCreates === undefined) {
		return state;
	}

	const confirmed = new Set(confirmNoBadge);
	const places = new Set(Object.keys(config.places ?? {}));
	return {
		...state,
		unconfirmedPaidCreates: state.unconfirmedPaidCreates.filter(({ key, kind }) => {
			return kind === "place" ? places.has(key) : kind !== undefined || !confirmed.has(key);
		}),
	};
}

/**
 * Keep the **Unconfirmed paid creates** that stop a create: those for a
 * declared badge, and those for a declared place. Importing or adopting the
 * item clears its marker, so a marked Key is never tracked. The universe
 * marker is not kept: it stops the universe create, which runs first.
 *
 * @param config - Effective config of the Environment.
 * @param state - Saved State, with or without the imports added.
 * @returns The Unconfirmed paid creates whose Key would be created.
 */
export function blockingUnconfirmed(
	config: Pick<ResolvedConfig, "badges" | "places">,
	state: Pick<BedrockState, "unconfirmedPaidCreates"> | undefined,
): ReadonlyArray<UnconfirmedPaidCreate> {
	const badges = new Set(Object.keys(config.badges ?? {}));
	const places = new Set(Object.keys(config.places ?? {}));
	return (state?.unconfirmedPaidCreates ?? []).filter(({ key, kind }) => {
		return kind !== "universe" && (kind === "place" ? places : badges).has(key);
	});
}

/**
 * Clear the **Unconfirmed paid creates** of the badges and places a run
 * imported: the import tracks the item Roblox made, so no create is left.
 *
 * @param state - State with the imports added.
 * @param imported - The items the run imported.
 * @returns State without the markers of imported items.
 */
export function withoutImported(
	state: BedrockState,
	imported: ReadonlyArray<ResourceCurrentState>,
): BedrockState {
	if (state.unconfirmedPaidCreates === undefined) {
		return state;
	}

	const keys = new Set(imported.map(({ key, kind }) => `${kind}:${key}`));
	return {
		...state,
		unconfirmedPaidCreates: state.unconfirmedPaidCreates.filter(({ key, kind = "badge" }) => {
			return !keys.has(`${kind}:${key}`);
		}),
	};
}

/**
 * Whether config declares an item an **Unconfirmed paid create** can hold:
 * a badge, or a place that names no `placeId`. Only then can saved State
 * hold a marker that stops the run.
 *
 * @param inputs - The flattened config entries.
 * @returns `true` when one entry can be held.
 */
export function declaresHoldable(inputs: ReadonlyArray<ResourceDesiredInput>): boolean {
	return inputs.some((input) => {
		return input.kind === "badge" || (input.kind === "place" && !("placeId" in input));
	});
}

/**
 * Whether an **Unconfirmed paid create** holds a place. A Deploy never skips
 * a held place create as a Deferred create, so such a marker stops the run.
 *
 * @param held - The Unconfirmed paid creates that stop a create.
 * @returns `true` when one of them is for a place.
 */
export function holdsPlace(held: ReadonlyArray<UnconfirmedPaidCreate>): boolean {
	return held.some(({ kind }) => kind === "place");
}

/**
 * Drop the badge creates an **Unconfirmed paid create** holds, as a Deploy
 * that allows Deferred creates skips them.
 *
 * @param ops - The Operations of the Diff.
 * @param held - The Unconfirmed paid creates that stop a create.
 * @returns The Operations without the held badge creates.
 */
export function withoutHeldCreates(
	ops: ReadonlyArray<Operation>,
	held: ReadonlyArray<UnconfirmedPaidCreate>,
): ReadonlyArray<Operation> {
	const keys = new Set(held.map(({ key }) => key));
	const dropped = new Set<Operation>(badgeCreatesIn(ops).filter((op) => keys.has(op.key)));
	return ops.filter((op) => !dropped.has(op));
}

/**
 * The **Unconfirmed paid create** that holds the universe: a universe create
 * ended without a known result, so no Deploy creates a universe again.
 *
 * @param state - Saved State of the Environment.
 * @returns The universe marker, if State holds one.
 */
export function universeMarker(
	state: Pick<BedrockState, "unconfirmedPaidCreates"> | undefined,
): UnconfirmedPaidCreate | undefined {
	return state?.unconfirmedPaidCreates?.find(({ kind }) => kind === "universe");
}

/**
 * Drop the universe marker once the config names a universe ID: while State
 * holds the universe, only the config can give that ID, so the hold is
 * settled. A run whose config names no universe (a supplied registry, for
 * example) settles nothing and keeps the marker.
 *
 * @param config - The resolved config of the run.
 * @param state - The saved State, absent before the first Deploy.
 * @returns The saved markers, without the universe marker when it is
 *   settled.
 */
export function settledUniverseMarkers(
	config: Pick<ResolvedConfig, "universe">,
	state: Pick<BedrockState, "unconfirmedPaidCreates"> | undefined,
): ReadonlyArray<UnconfirmedPaidCreate> {
	const markers = state?.unconfirmedPaidCreates ?? [];
	return config.universe?.universeId === undefined
		? markers
		: markers.filter(({ kind }) => kind !== "universe");
}

/**
 * The **Unconfirmed paid create** marker that records a place create whose
 * outcome is unknown, so the next Deploy refuses to create the Key again.
 *
 * @param err - The unconfirmed place create.
 * @returns The marker to write to State.
 */
export function unconfirmedPlaceMarker(err: UnconfirmedPlaceCreateError): UnconfirmedPaidCreate {
	return { key: err.key, name: err.key, kind: "place", sentAt: err.sentAt };
}
