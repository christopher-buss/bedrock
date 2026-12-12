import { badgeCreatesIn } from "./capacity-check.ts";
import type { ResourceDesiredInput } from "./flatten.ts";
import type { Operation } from "./operations.ts";
import type { ResourceCurrentState } from "./resources.ts";
import type { ResolvedConfig } from "./schema.ts";
import type { BedrockState, UnconfirmedPaidCreate } from "./state.ts";

/**
 * Clear the **Unconfirmed paid creates** no create is left for: those the
 * user confirms made no badge, and those of a place config no longer
 * declares (the user removed the entry or gave it a new Key). Other place
 * markers stay until an import clears them.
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
			return kind === "place" ? places.has(key) : !confirmed.has(key);
		}),
	};
}

/**
 * Keep the **Unconfirmed paid creates** that stop a create: those for a
 * declared badge, and those for a declared place. Importing or adopting the
 * item clears its marker, so a marked Key is never tracked.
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
		return (kind === "place" ? places : badges).has(key);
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
