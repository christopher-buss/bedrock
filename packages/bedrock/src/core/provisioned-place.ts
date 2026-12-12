import type { ResourceDesiredInput } from "./flatten.ts";
import type { ResourceDesiredState } from "./resources.ts";

/**
 * Whether a place is provisioned (it names no `placeId`) and declares a file
 * to publish. Its create copies the template before the build step, and its
 * file is published over the template afterwards, so players never see the
 * template.
 *
 * @param input - A flattened resource input or a desired state.
 * @returns `true` for a provisioned place with a `filePath`.
 */
export function isProvisionedBuildablePlace(
	input: ResourceDesiredInput | ResourceDesiredState,
): boolean {
	return (
		!("retired" in input) &&
		input.kind === "place" &&
		input.placeId === undefined &&
		input.filePath !== undefined
	);
}
