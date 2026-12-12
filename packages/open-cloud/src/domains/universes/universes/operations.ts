import type { OperationLimit } from "../../../internal/http/rate-limit-queue.ts";

const CREATE_UNIVERSE_PER_MINUTE = 300;
const SECONDS_PER_MINUTE = 60;

/**
 * Per-second request ceiling for creating a universe, from
 * `x-roblox-rate-limits` on the `Places_CreateUniverse` operation in the
 * vendored OpenAPI schema (300 requests per minute).
 */
export const CREATE_OPERATION_LIMIT: OperationLimit = Object.freeze({
	maxPerSecond: CREATE_UNIVERSE_PER_MINUTE / SECONDS_PER_MINUTE,
	operationKey: "universes.create",
});

/**
 * Scopes required to create a universe, sourced from `x-roblox-scopes` on
 * the `Places_CreateUniverse` operation in the vendored OpenAPI schema.
 */
export const CREATE_REQUIRED_SCOPES: ReadonlyArray<string> = Object.freeze(["universe:write"]);
