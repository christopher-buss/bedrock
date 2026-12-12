import { PermissionError, type Result } from "@bedrock-rbx/ocale";

import type { Operation } from "../core/operations.ts";
import type { ResourceDriver } from "../ports/resource-driver.ts";

/**
 * The API key may not create places: Roblox refused the check a Deploy
 * sends before its first place create. The `cause` names the missing
 * `universe.place:write` scope. The Deploy ran no Operation.
 *
 * @since unreleased
 *
 * @example
 * ```ts
 * import { PermissionError } from "@bedrock-rbx/ocale";
 * import type { CreateKeyRejectedError } from "@bedrock-rbx/core";
 *
 * const refusal: CreateKeyRejectedError = {
 *     cause: new PermissionError("HTTP 403", {
 *         operationKey: "places.create",
 *         requiredScopes: ["universe.place:write"],
 *         statusCode: 403,
 *     }),
 *     kind: "createKeyRejected",
 *     resourceKind: "place",
 * };
 * expect(refusal.cause.requiredScopes).toEqual(["universe.place:write"]);
 * ```
 */
export interface CreateKeyRejectedError {
	/** Roblox's refusal, naming the scope the API key lacks. */
	readonly cause: PermissionError;
	/** Stage discriminator. */
	readonly kind: "createKeyRejected";
	/** The Kind the API key may not create. */
	readonly resourceKind: "place";
}

/**
 * Check that the API key may create places before the first place create.
 * The check is sent once, and only when the Diff creates a place.
 *
 * @param inputs - The Diff's Operations and the place Driver.
 * @returns Success when the run may go on, or the refusal.
 */
export async function checkPlaceKeyAsync({
	ops,
	place,
}: {
	readonly ops: ReadonlyArray<Operation>;
	readonly place: Pick<ResourceDriver<"place">, "probeCreate">;
}): Promise<Result<undefined, CreateKeyRejectedError>> {
	if (!ops.some(createsPlace)) {
		return { data: undefined, success: true };
	}

	const reply = await place.probeCreate?.();
	if (reply?.success === false && isScopeRefusal(reply.err)) {
		return {
			err: { cause: reply.err, kind: "createKeyRejected", resourceKind: "place" },
			success: false,
		};
	}

	return { data: undefined, success: true };
}

function isScopeRefusal(err: unknown): err is PermissionError {
	return err instanceof PermissionError && err.statusCode === 403;
}

function createsPlace(op: Operation): boolean {
	return op.type === "create" && op.desired.kind === "place" && op.desired.placeId === undefined;
}
