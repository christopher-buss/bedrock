import type { ResourceKey } from "../types/ids.ts";
import type { ResourceCurrentState, ResourceKind } from "./resources.ts";

/** What a place declaration says about its identity. */
interface PlaceIdDeclaration {
	readonly key: ResourceKey;
	readonly kind: ResourceKind;
	readonly placeId?: string | undefined;
	readonly retired?: "untrack" | true;
}

/**
 * Settle each saved place against the `placeId` its declaration names. A
 * place whose declaration dropped its ID keeps being managed, its ID moved
 * into Outputs. A provisioned place whose declaration now names the tracked
 * ID is unchanged. One whose declaration names another ID is refused.
 *
 * @param declarations - Full config identities.
 * @param resources - Saved resources, after Key renames.
 * @returns The resources, or the refusal of a changed ID.
 */
export function rebindPlaceIds(
	declarations: ReadonlyArray<PlaceIdDeclaration>,
	resources: ReadonlyArray<ResourceCurrentState>,
): ReadonlyArray<ResourceCurrentState> | string {
	return (
		provisionedIdConflict(declarations, resources) ??
		resources.map((resource) => withPlaceIdInOutputs(resource, declarations))
	);
}

/**
 * The declaration of a saved place, by its Key.
 *
 * @param resource - Saved place, after Key renames.
 * @param declarations - Full config identities.
 * @returns The place's declaration, if config declares it.
 */
function placeDeclaration(
	resource: ResourceCurrentState<"place">,
	declarations: ReadonlyArray<PlaceIdDeclaration>,
): PlaceIdDeclaration | undefined {
	return declarations.find((entry) => entry.kind === "place" && entry.key === resource.key);
}

/**
 * Why a provisioned place cannot take the `placeId` its declaration now
 * names: State tracks the place a deploy created, and a different ID would
 * silently abandon it. Naming the tracked ID is fine.
 *
 * @param declarations - Full config identities.
 * @param resources - Saved resources, after Key renames.
 * @returns The refusal, or `undefined` when no declaration names another ID.
 */
function provisionedIdConflict(
	declarations: ReadonlyArray<PlaceIdDeclaration>,
	resources: ReadonlyArray<ResourceCurrentState>,
): string | undefined {
	for (const resource of resources) {
		if (resource.kind !== "place") {
			continue;
		}

		const provisioned = resource.outputs.placeId;
		const declared = placeDeclaration(resource, declarations)?.placeId;
		if (provisioned !== undefined && declared !== undefined && declared !== provisioned) {
			return `Place '${resource.key}' tracks place ${provisioned}, which a deploy created, but config now names placeId ${declared}. Remove the placeId to keep managing place ${provisioned}. To manage place ${declared}, import place ${declared} under its own Key, or rename this Key with movedFrom on a new entry so place ${provisioned} stays tracked there.`;
		}
	}

	return undefined;
}

/**
 * Move the `placeId` of a saved place into its Outputs once its declaration
 * names none, so the place stays managed as if a deploy had created it. A
 * retired declaration keeps the saved place as it is.
 *
 * @param resource - Saved resource, after Key renames.
 * @param declarations - Full config identities.
 * @returns The resource, with its place ID in Outputs when config dropped it.
 */
function withPlaceIdInOutputs(
	resource: ResourceCurrentState,
	declarations: ReadonlyArray<PlaceIdDeclaration>,
): ResourceCurrentState {
	if (resource.kind !== "place" || resource.placeId === undefined) {
		return resource;
	}

	const declaration = placeDeclaration(resource, declarations);
	if (
		declaration === undefined ||
		declaration.placeId !== undefined ||
		declaration.retired !== undefined
	) {
		return resource;
	}

	const { placeId, ...moved } = resource;
	return { ...moved, outputs: { ...resource.outputs, placeId } };
}
