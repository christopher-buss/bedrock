import type { Operation } from "../core/operations.ts";
import type { ResourceDriver } from "../ports/resource-driver.ts";

/**
 * Check that the API key may create places before the first place create.
 * The check is sent once, and only when the Diff creates a place.
 *
 * @param inputs - The Diff's Operations and the place Driver.
 */
export async function checkPlaceKeyAsync({
	ops,
	place,
}: {
	readonly ops: ReadonlyArray<Operation>;
	readonly place: Pick<ResourceDriver<"place">, "probeCreate">;
}): Promise<void> {
	if (ops.some(createsPlace)) {
		await place.probeCreate?.();
	}
}

function createsPlace(op: Operation): boolean {
	return op.type === "create" && op.desired.kind === "place" && op.desired.placeId === undefined;
}
