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

/**
 * Refuse to retire a provisioned universe while config still declares a
 * place State tracks: the universe's retirement drops its root place from
 * State, and Roblox keeps no universe for the other places.
 *
 * @param declarations - Full config identities, with orphans as retired.
 * @param current - Saved resources.
 * @returns `Ok`, or the refused universe retirement.
 */
export function assertUniverseRetirement(
	declarations: ReadonlyArray<Declaration>,
	current: ReadonlyArray<ResourceCurrentState>,
): Result<undefined, RetirementError> {
	const universe = current.find((resource) => resource.kind === "universe");
	const kept = declarations
		.filter((entry) => {
			return (
				entry.kind === "place" &&
				entry.retired === undefined &&
				current.some(
					(resource) => resource.kind === entry.kind && resource.key === entry.key,
				)
			);
		})
		.map((entry) => entry.key);
	if (universe === undefined || !isRetiringUniverse(declarations) || kept.length === 0) {
		return { data: undefined, success: true };
	}

	return {
		err: {
			key: universe.key,
			kind: "retirementRejected",
			message: `Cannot retire universe '${universe.key}' while config still declares its places (${kept.join(", ")}). Remove those places from config, or retire them, then deploy again.`,
		},
		success: false,
	};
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
