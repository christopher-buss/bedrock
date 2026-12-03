import { declaredPlaceIds } from "./import-places.ts";
import type {
	AdoptItem,
	AdoptTarget,
	ImportPlanInput,
	ImportReadKind,
	ImportSelection,
} from "./import-plan-types.ts";

/** What to adopt when the import runs without a picker. */
export interface AdoptRequest {
	/** `all`, or the targets named; nothing when absent. */
	readonly adopt?: "all" | ReadonlyArray<AdoptTarget> | undefined;
	/** The only Kinds read; every Kind when absent. */
	readonly kinds?: ReadonlyArray<ImportReadKind> | undefined;
	/** The items named for import. */
	readonly selections?: ReadonlyArray<ImportSelection> | undefined;
}

/**
 * Whether the universe must be read even when no place is listed: the
 * picker offers it, and an adopt may name it.
 *
 * @param request - The adopt request, and whether a picker runs.
 * @returns `true` when the universe is read.
 */
export function wantsUniverse({
	adopt,
	picker,
}: Pick<AdoptRequest, "adopt"> & { readonly picker: boolean }): boolean {
	return picker || adopt === "all" || (adopt ?? []).some(({ kind }) => kind === "universe");
}

/**
 * The items to read by ID: the named items and the places an adopt names.
 *
 * @param request - The named items and the adopt request.
 * @returns The items to read.
 */
export function readSelections({
	adopt,
	selections,
}: AdoptRequest): ReadonlyArray<ImportSelection> {
	const places = adopt === "all" ? [] : (adopt ?? []).filter(({ kind }) => kind === "place");
	return [
		...(selections ?? []),
		...places.map(({ robloxId }) => ({ kind: "place" as const, robloxId })),
	];
}

/**
 * The adoptable items of the Kinds read.
 *
 * @param adoptable - Every adoptable item.
 * @param kinds - The only Kinds read; every Kind when absent.
 * @returns The items whose Kind is read.
 */
export function adoptableOfKinds(
	adoptable: ReadonlyArray<AdoptItem>,
	kinds: AdoptRequest["kinds"],
): ReadonlyArray<AdoptItem> {
	return adoptable.filter(({ kind }) => kinds === undefined || kinds.includes(kind));
}

/**
 * Split the named items into imports and adopts: a place the source
 * Environment declares is adopted, every other item is imported.
 *
 * @param request - The adopt request and the named items.
 * @param planned - The plan input and the adoptable items.
 * @returns The adopt targets, and the selections left to import.
 */
export function splitAdopts(
	request: AdoptRequest,
	{
		adoptable,
		input,
	}: { readonly adoptable: ReadonlyArray<AdoptItem>; readonly input: ImportPlanInput },
): {
	readonly adopt: ReadonlyArray<AdoptTarget>;
	readonly selections: ReadonlyArray<ImportSelection>;
} {
	const declared = new Set(declaredPlaceIds(input.config, input.environment).map(([id]) => id));
	const named = request.selections ?? [];
	const routed = named.filter(({ kind, robloxId }) => kind === "place" && declared.has(robloxId));
	return {
		adopt: [
			...adoptTargets(request, adoptable),
			...routed.map(({ robloxId }) => ({ kind: "place" as const, robloxId })),
		],
		selections: named.filter((selection) => !routed.includes(selection)),
	};
}

/**
 * The label of a universe or place to adopt.
 *
 * @param item - The resource.
 * @returns `universe`, or `place:<key>`.
 */
export function adoptLabel({ key, kind }: Pick<AdoptItem, "key" | "kind">): string {
	return kind === "universe" ? "universe" : `place:${key}`;
}

/**
 * `kind:key` of each adopted resource its Environment redacts.
 *
 * @param adopted - The adopted universe and places.
 * @returns `universe` or `place:<key>` for each redacted one.
 */
export function redactedAdopts(adopted: ReadonlyArray<AdoptItem>): ReadonlyArray<string> {
	return adopted.filter(({ redacted }) => redacted === true).map(adoptLabel);
}

function adoptTargets(
	{ adopt, kinds }: AdoptRequest,
	adoptable: ReadonlyArray<AdoptItem>,
): ReadonlyArray<AdoptTarget> {
	if (adopt !== "all") {
		return adopt ?? [];
	}

	return adoptableOfKinds(adoptable, kinds).map(({ kind, robloxId }) => ({ kind, robloxId }));
}
