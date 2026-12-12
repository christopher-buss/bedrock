import { ApiError, type OpenCloudError, PermissionError, type Result } from "@bedrock-rbx/ocale";

import type { Operation } from "../core/operations.ts";
import type { ProgressPort } from "../ports/progress-port.ts";
import type { ResourceDriver } from "../ports/resource-driver.ts";

/**
 * The API key may not create places or universes: Roblox refused the check
 * a Deploy sends before its first create of that Kind. The `cause` names the
 * missing scope: `universe.place:write` for a place, `universe:write` for a
 * universe, which must cover all experiences. The Deploy ran no Operation.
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
	readonly resourceKind: CreateKeyKind;
}

/** A Kind whose create a Deploy checks the API key for. */
type CreateKeyKind = "place" | "universe";

/**
 * Check that the API key may create a Kind: send the Driver's create that
 * Roblox must reject as invalid. A 400 passes; a 403 refuses; any other
 * reply warns and the run goes on. A Driver with no such create passes.
 *
 * @param inputs - The Driver, the Environment, the Progress port that
 *   reports a warning, and the Kind the check is for.
 * @returns Success when the run may go on, or the refusal.
 */
export async function checkCreateKeyAsync({
	driver,
	environment,
	progress,
	resourceKind,
}: {
	readonly driver: Pick<ResourceDriver<CreateKeyKind>, "probeCreate">;
	readonly environment: string;
	readonly progress: ProgressPort;
	readonly resourceKind: CreateKeyKind;
}): Promise<Result<undefined, CreateKeyRejectedError>> {
	const reply = await driver.probeCreate?.();
	if (reply === undefined || isInvalidRequest(reply)) {
		return { data: undefined, success: true };
	}

	if (!reply.success && isScopeRefusal(reply.err)) {
		return {
			err: { cause: reply.err, kind: "createKeyRejected", resourceKind },
			success: false,
		};
	}

	progress.emit({
		...(reply.success ? {} : { cause: reply.err }),
		environment,
		kind: "createKeyCheckInconclusive",
		resourceKind,
	});
	return { data: undefined, success: true };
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

	return checkCreateKeyAsync({ driver: place, environment, progress, resourceKind: "place" });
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
