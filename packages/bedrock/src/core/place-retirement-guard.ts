import type { Result } from "@bedrock-rbx/ocale";

import type { ResourceKey } from "../types/ids.ts";
import type { BuildDesiredError } from "./kinds/module.ts";
import { resolvePlaceId } from "./resolve-roblox-id.ts";
import type { ResourceCurrentState, ResourceKind } from "./resources.ts";
import { rootPlaceRetirementRefusal } from "./retirement-refusals.ts";

interface Declaration {
	readonly key: ResourceKey;
	readonly kind: ResourceKind;
	readonly placeId?: string | undefined;
	readonly retired?: "untrack" | true;
}

type RetirementError = Extract<BuildDesiredError, { kind: "retirementRejected" }>;

/**
 * Refuse a place retirement that would hide the root place a universe keeps,
 * or a place another entry still adopts.
 *
 * @param declarations - Full config identities, with orphans as retired.
 * @param current - Saved resources.
 * @returns `Ok`, or the first refused retirement.
 */
export function assertPlaceRetirements(
	declarations: ReadonlyArray<Declaration>,
	current: ReadonlyArray<ResourceCurrentState>,
): Result<undefined, RetirementError> {
	const rootPlaceId = keptRootPlaceId(declarations, current);
	for (const entry of declarations) {
		if (entry.kind !== "place" || entry.retired !== true) {
			continue;
		}

		const place = current.find(
			(resource) => resource.kind === "place" && resource.key === entry.key,
		);
		if (place?.kind !== "place") {
			continue;
		}

		const message = placeRetirementRefusal(place, { declarations, rootPlaceId });
		if (message !== undefined) {
			return {
				err: {
					key: entry.key,
					kind: "retirementRejected",
					message,
				},
				success: false,
			};
		}
	}

	return { data: undefined, success: true };
}

function placeRetirementRefusal(
	place: ResourceCurrentState<"place">,
	{
		declarations,
		rootPlaceId,
	}: {
		readonly declarations: ReadonlyArray<Declaration>;
		readonly rootPlaceId: string | undefined;
	},
): string | undefined {
	const placeId = resolvePlaceId(place, place);
	if (placeId === undefined) {
		return undefined;
	}

	if (rootPlaceId === placeId) {
		return rootPlaceRetirementRefusal(place.key, placeId);
	}

	const adopted = declarations.find((desired) => resolvePlaceId(desired) === placeId);
	return adopted === undefined
		? undefined
		: `Cannot retire place '${place.key}' (${placeId}): it is still adopted by place '${adopted.key}'.`;
}

/**
 * Whether the saved universe leaves config. Only a provisioned universe gets
 * this far: removing an adopted one is refused before any place retirement
 * is checked.
 *
 * @param declarations - Full config identities, with orphans as retired.
 * @returns `true` when no live universe entry is declared.
 */
function isRetiringUniverse(declarations: ReadonlyArray<Declaration>): boolean {
	return declarations.every((entry) => entry.kind !== "universe" || entry.retired === true);
}

/**
 * Root place a place retirement must leave alone. A provisioned universe
 * that leaves config retires with its root place, so it guards none.
 *
 * @param declarations - Full config identities.
 * @param current - Saved resources.
 * @returns The root place ID, or `undefined` when no universe keeps one.
 */
function keptRootPlaceId(
	declarations: ReadonlyArray<Declaration>,
	current: ReadonlyArray<ResourceCurrentState>,
): string | undefined {
	const universe = current.find((resource) => resource.kind === "universe");
	if (universe === undefined || isRetiringUniverse(declarations)) {
		return undefined;
	}

	return universe.outputs.rootPlaceId;
}
