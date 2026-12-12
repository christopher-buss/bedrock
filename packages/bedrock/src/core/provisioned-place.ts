import type { ResourceKey } from "../types/ids.ts";
import type { ResourceDesiredInput, RetiredInput } from "./flatten.ts";
import type { ResourceCurrentState, ResourceDesiredState } from "./resources.ts";

/**
 * Whether a place is provisioned (it names no `placeId`) and declares a file
 * to publish. Its create copies the template before the build step, and its
 * file is published over the template afterwards, so players never see the
 * template.
 *
 * @template T - A flattened resource input or a desired state.
 * @param input - A flattened resource input or a desired state.
 * @returns `true` for a provisioned place with a `filePath`.
 */
export function isProvisionedBuildablePlace<T extends ResourceDesiredInput | ResourceDesiredState>(
	input: T,
): input is Extract<T, { readonly filePath: string | undefined }> {
	return (
		!("retired" in input) &&
		input.kind === "place" &&
		input.placeId === undefined &&
		input.filePath !== undefined
	);
}

/**
 * The inputs the asset stage reconciles. A provisioned place with a file
 * joins them without its file, so the stage creates it from its template
 * before the build step and the publish stage publishes the built file.
 *
 * @param resources - Flattened resource inputs from `flattenConfig`.
 * @returns The inputs, each provisioned place with a file stripped of it.
 */
export function withoutProvisionedFiles(
	resources: ReadonlyArray<ResourceDesiredInput>,
): ReadonlyArray<ResourceDesiredInput> {
	return resources.map((input) => {
		return isProvisionedBuildablePlace(input) ? { ...input, filePath: undefined } : input;
	});
}

/**
 * Drop each provisioned place with a file that State already tracks from the
 * asset stage's desired state. Only its create runs in that stage; once it
 * exists, the publish stage alone reconciles it.
 *
 * @param desired - The asset stage's desired state.
 * @param sources - The flattened inputs and the resources State tracks.
 * @returns The desired state without tracked provisioned places with a file.
 */
export function withoutTrackedProvisions(
	desired: ReadonlyArray<ResourceDesiredState | RetiredInput>,
	{
		prior,
		resources,
	}: {
		readonly prior: ReadonlyArray<ResourceCurrentState>;
		readonly resources: ReadonlyArray<ResourceDesiredInput>;
	},
): ReadonlyArray<ResourceDesiredState | RetiredInput> {
	const tracked = new Set<string>(
		prior.filter((resource) => resource.kind === "place").map(({ key }) => key),
	);
	const provisioned = new Set<ResourceKey>(
		resources.filter((input) => isProvisionedBuildablePlace(input)).map(({ key }) => key),
	);
	return desired.filter((entry) => {
		if (entry.kind !== "place" || !provisioned.has(entry.key)) {
			return true;
		}

		// A renamed Key is still tracked under the Key it moves from.
		const isTracked =
			tracked.has(entry.key) || ("movedFrom" in entry && tracked.has(entry.movedFrom));
		return !isTracked;
	});
}
