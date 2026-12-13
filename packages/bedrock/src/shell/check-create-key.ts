import { ApiError, type OpenCloudError, PermissionError, type Result } from "@bedrock-rbx/ocale";

import type { Operation } from "../core/operations.ts";
import type { ProgressPort } from "../ports/progress-port.ts";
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
 * The check is sent once, and only when the Diff creates a place. A 400
 * passes; a 403 refuses; any other reply warns and the run goes on.
 *
 * @param inputs - The Environment, the Diff's Operations, the place Driver,
 *   and the Progress port that reports a warning.
 * @returns Success when the run may go on, or the refusal.
 */
export async function checkPlaceKeyAsync({
	environment,
	ops,
	place,
	progress,
}: {
	readonly environment: string;
	readonly ops: ReadonlyArray<Operation>;
	readonly place: Pick<ResourceDriver<"place">, "probeCreate">;
	readonly progress: ProgressPort;
}): Promise<Result<undefined, CreateKeyRejectedError>> {
	if (!ops.some(createsPlace)) {
		return { data: undefined, success: true };
	}

	const reply = await place.probeCreate?.();
	if (reply === undefined || isInvalidRequest(reply)) {
		return { data: undefined, success: true };
	}

	if (!reply.success && isScopeRefusal(reply.err)) {
		return {
			err: { cause: reply.err, kind: "createKeyRejected", resourceKind: "place" },
			success: false,
		};
	}

	progress.emit({
		...(reply.success ? {} : { cause: reply.err }),
		environment,
		kind: "createKeyCheckInconclusive",
		resourceKind: "place",
	});
	return { data: undefined, success: true };
}

function isInvalidRequest(reply: Result<unknown, OpenCloudError>): boolean {
	return !reply.success && reply.err instanceof ApiError && reply.err.statusCode === 400;
}

function isScopeRefusal(err: unknown): err is PermissionError {
	return err instanceof PermissionError && err.statusCode === 403;
}

function createsPlace(op: Operation): boolean {
	return op.type === "create" && op.desired.kind === "place" && op.desired.placeId === undefined;
}
