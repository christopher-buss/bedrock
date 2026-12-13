import type { Result } from "@bedrock-rbx/ocale";
import type { UniverseOwner } from "@bedrock-rbx/ocale/universes";

import { requireUniverseId } from "../core/resolve-roblox-id.ts";
import type { ResolvedConfig } from "../core/schema.ts";
import type { ResourceDriver } from "../ports/resource-driver.ts";
import type { LiveCheckError } from "./read-live-state.ts";

/**
 * The universe entry declares a `groupId` that does not own the live
 * universe: another group or a user owns it. The Deploy ran no Operation.
 *
 * @since unreleased
 *
 * @example
 * ```ts
 * import type { UniverseOwnerMismatchError } from "@bedrock-rbx/core";
 *
 * const refusal: UniverseOwnerMismatchError = {
 *     declaredGroupId: "42",
 *     kind: "universeOwnerMismatch",
 *     liveOwner: { id: "7777", kind: "user" },
 *     universeId: "1234567890",
 * };
 * expect(refusal.liveOwner.kind).toBe("user");
 * ```
 */
export interface UniverseOwnerMismatchError {
	/** The group the config declares as the universe owner. */
	readonly declaredGroupId: string;
	/** Stage discriminator. */
	readonly kind: "universeOwnerMismatch";
	/** The group or user that owns the live universe. */
	readonly liveOwner: UniverseOwner;
	/** The universe whose owner was read. */
	readonly universeId: string;
}

/**
 * Check that the group a universe entry declares owns the live universe. A
 * universe without `groupId`, or a universe Driver that cannot read its
 * owner, reads nothing.
 *
 * @param inputs - The resolved config and universe Driver.
 * @returns Nothing when the owner matches, or the mismatch or read failure.
 */
export async function checkUniverseOwnerAsync({
	config: { universe },
	universe: driver,
}: {
	readonly config: ResolvedConfig;
	readonly universe: ResourceDriver<"universe"> | undefined;
}): Promise<Result<undefined, LiveCheckError | UniverseOwnerMismatchError>> {
	if (universe?.groupId === undefined || driver?.readOwner === undefined) {
		return { data: undefined, success: true };
	}

	const { groupId: declaredGroupId } = universe;
	const universeId = requireUniverseId(universe);
	const owner = await driver.readOwner(universeId);
	if (!owner.success) {
		return {
			err: { cause: owner.err, kind: "liveCheckFailed", resourceKind: "universe" },
			success: false,
		};
	}

	const liveOwner = owner.data;
	if (liveOwner.kind === "group" && liveOwner.id === declaredGroupId) {
		return { data: undefined, success: true };
	}

	return {
		err: { declaredGroupId, kind: "universeOwnerMismatch", liveOwner, universeId },
		success: false,
	};
}
