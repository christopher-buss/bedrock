import type { ResourceKey } from "../types/ids.ts";
import type { ResourceCurrentState, ResourceDesiredState, ResourceKind } from "./resources.ts";

/**
 * Fields shared by every operation variant.
 *
 * `key` is hoisted to op-level (rather than nested under `desired` or
 * `current`) so callers can read it from any variant without first narrowing
 * on the discriminator. `applyOps` and logging both rely on this uniform
 * access pattern.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { asResourceKey, type BaseOperation } from "@bedrock-rbx/core";
 *
 * const base: BaseOperation = { key: asResourceKey("vip-pass") };
 *
 * expect(base.key).toBe("vip-pass");
 * ```
 */
export interface BaseOperation {
	/**
	 * Resource key copied from the desired or current entry the op describes.
	 */
	readonly key: ResourceKey;
}

/**
 * Reconcile an absent resource: produced when a `desired` entry has no
 * matching `current` entry. The driver creates the resource and records the
 * Roblox-assigned outputs into state.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import {
 *     asResourceKey,
 *     asSha256Hex,
 *     type CreateOperation,
 * } from "@bedrock-rbx/core";
 *
 * const op: CreateOperation = {
 *     desired: {
 *         description: "Grants VIP perks.",
 *         icon: { "en-us": "assets/vip-icon.png" },
 *         iconFileHashes: {
 *             "en-us": asSha256Hex(
 *                 "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *             ),
 *         },
 *         key: asResourceKey("vip-pass"),
 *         kind: "gamePass",
 *         name: "VIP Pass",
 *         price: 500,
 *     },
 *     key: asResourceKey("vip-pass"),
 *     type: "create",
 * };
 *
 * expect(op.type).toBe("create");
 * expect(op.desired.kind).toBe("gamePass");
 * ```
 */
export interface CreateOperation extends BaseOperation {
	/** Declared desired state to materialize through the driver. */
	readonly desired: ResourceDesiredState;
	/** Discriminator tag for the `Operation` union. */
	readonly type: "create";
}

/**
 * Reconcile a drifted resource: produced when a `desired` entry differs from
 * its matching `current` entry. Both states are carried so the driver can
 * compare file inputs while writing every managed field. A live icon
 * replacement also produces an update when file hashes remain unchanged.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import {
 *     asResourceKey,
 *     asRobloxAssetId,
 *     asSha256Hex,
 *     type UpdateOperation,
 * } from "@bedrock-rbx/core";
 *
 * const op: UpdateOperation = {
 *     current: {
 *         description: "Grants VIP perks.",
 *         icon: { "en-us": "assets/vip-icon.png" },
 *         iconFileHashes: {
 *             "en-us": asSha256Hex(
 *                 "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *             ),
 *         },
 *         key: asResourceKey("vip-pass"),
 *         kind: "gamePass",
 *         name: "VIP Pass",
 *         outputs: {
 *             assetId: asRobloxAssetId("9876543210"),
 *             iconAssetIds: { "en-us": asRobloxAssetId("1122334455") },
 *         },
 *         price: 500,
 *     },
 *     desired: {
 *         description: "Grants VIP perks plus emote.",
 *         icon: { "en-us": "assets/vip-icon.png" },
 *         iconFileHashes: {
 *             "en-us": asSha256Hex(
 *                 "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *             ),
 *         },
 *         key: asResourceKey("vip-pass"),
 *         kind: "gamePass",
 *         name: "VIP Pass",
 *         price: 750,
 *     },
 *     changedFields: ["description", "price", "icon"],
 *     // Restore an externally replaced icon with the same local bytes.
 *     forceIconUpload: true,
 *     key: asResourceKey("vip-pass"),
 *     type: "update",
 * };
 *
 * expect(op.type).toBe("update");
 * expect(op.changedFields).toStrictEqual(["description", "price", "icon"]);
 * expect(op.forceIconUpload).toBe(true);
 * if (op.desired.kind === "gamePass") {
 *     expect(op.desired.price).toBe(750);
 * }
 * if (op.current.kind === "gamePass") {
 *     expect(op.current.outputs.assetId).toBe("9876543210");
 * }
 * ```
 */
export interface UpdateOperation extends BaseOperation {
	/**
	 * Fields changed by config or an out-of-band edit. Includes `icon` for a
	 * replaced asset even when paths and hashes match. Never empty.
	 */
	readonly changedFields: ReadonlyArray<string>;
	/**
	 * Comparison baseline, refreshed from Live state when checked. Drivers
	 * retain full managed-field writes against `desired`.
	 */
	readonly current: ResourceCurrentState;
	/** Declared desired state to converge toward. */
	readonly desired: ResourceDesiredState;
	/**
	 * Upload the effective Desired local icon despite an unchanged file hash.
	 * This instruction applies once and is never persisted in State.
	 * @since 0.5.0
	 */
	readonly forceIconUpload?: boolean;
	/**
	 * Reporting annotation for an update restoring an out-of-band edit.
	 * @since 0.5.0
	 */
	readonly reason?: "outOfBandEdit";
	/** Discriminator tag for the `Operation` union. */
	readonly type: "update";
}

/**
 * Acknowledge that a resource is already in sync: produced when a `desired`
 * entry matches its `current` entry exactly. The driver performs no I/O for
 * this variant.
 *
 * Carries `key` and `kind` so progress renderers and adapters can describe the
 * unchanged resource without re-looking it up in the desired or current
 * snapshots passed to `diff`.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { asResourceKey, type NoopOperation } from "@bedrock-rbx/core";
 *
 * const op: NoopOperation = {
 *     key: asResourceKey("vip-pass"),
 *     kind: "gamePass",
 *     type: "noop",
 * };
 *
 * expect(op.type).toBe("noop");
 * expect(op.kind).toBe("gamePass");
 * expect(op.key).toBe("vip-pass");
 * ```
 */
export interface NoopOperation extends BaseOperation {
	/**
	 * Resource-kind discriminator copied from the matching desired/current
	 * entry.
	 */
	readonly kind: ResourceKind;
	/** Discriminator tag for the `Operation` union. */
	readonly type: "noop";
}

/**
 * Drop a resource's state entry without touching the live Roblox item.
 *
 * @since 0.4.0
 *
 * @example
 * ```ts
 * import { asResourceKey, asRobloxAssetId, type UntrackOperation } from "@bedrock-rbx/core";
 * const op: UntrackOperation = {
 *     key: asResourceKey("lobby"),
 *     type: "untrack",
 *     current: {
 *         key: asResourceKey("lobby"), kind: "place", placeId:
 *         asRobloxAssetId("123"), description: undefined, displayName:
 *         "Lobby", filePath: undefined, fileHash: undefined, serverSize:
 *         undefined, outputs: { versionNumber: undefined },
 *     },
 * };
 * expect(op.current.kind).toBe("place");
 * ```
 */
export interface UntrackOperation extends BaseOperation {
	/** Last-known state identifying the item being untracked. */
	readonly current: ResourceCurrentState<Exclude<ResourceKind, "universe">>;
	/** Discriminator tag for the Operation union. */
	readonly type: "untrack";
}

/**
 * Hide a live resource, then drop its state entry only after success.
 * Failed retirement retains current state so a later deploy can retry.
 *
 * @since 0.4.0
 *
 * @example
 * ```ts
 * import { asResourceKey, asRobloxAssetId, asSha256Hex, type RetireOperation } from "@bedrock-rbx/core";
 * const op: RetireOperation = {
 *     key: asResourceKey("vip"), type: "retire",
 *     current: {
 *         key: asResourceKey("vip"), kind: "gamePass", name: "VIP Pass",
 *         description: "Perks", price: 500, icon: { "en-us": "vip.png" },
 *         iconFileHashes: { "en-us": asSha256Hex("a".repeat(64)) }, outputs: {
 *         assetId: asRobloxAssetId("123"), iconAssetIds: { "en-us":
 *         asRobloxAssetId("456") } },
 *     },
 * };
 * expect(op.current.kind).toBe("gamePass");
 * ```
 */
export interface RetireOperation extends BaseOperation {
	/**
	 * Last-known state identifying the live resource to retire. A universe
	 * appears here only when bedrock provisioned it (since unreleased).
	 */
	readonly current: ResourceCurrentState;
	/** Discriminator tag for the Operation union. */
	readonly type: "retire";
}

/**
 * Discriminated union of every reconciliation step `diff` produces and
 * `applyOps` consumes. The `type` field is the discriminator (`kind` is
 * reserved for the resource discriminator in `ResourceDesiredState`).
 *
 * A `delete` variant is intentionally absent: Roblox cannot delete these
 * resources. A `retired: true` entry yields `retire`, which hides the live
 * item and drops its state; `retired: "untrack"` yields `untrack`, which drops
 * the state alone. A resource present only in current state (an orphan) is
 * refused before any operation by default, or retired when the config sets
 * `orphans: "retire"`.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { asResourceKey, type Operation } from "@bedrock-rbx/core";
 *
 * function describeOp(op: Operation): string {
 *     switch (op.type) {
 *         case "create": {
 *             return `create ${op.desired.kind} ${op.key}`;
 *         }
 *         case "update": {
 *             return `update ${op.desired.kind} ${op.key}`;
 *         }
 *         case "retire":
 *         case "untrack": {
 *             return `${op.type} ${op.current.kind} ${op.key}`;
 *         }
 *         case "noop": {
 *             return `noop ${op.key}`;
 *         }
 *     }
 * }
 *
 * const op: Operation = {
 *     key: asResourceKey("vip-pass"),
 *     kind: "gamePass",
 *     type: "noop",
 * };
 *
 * expect(describeOp(op)).toBe("noop vip-pass");
 * ```
 */
export type Operation =
	| CreateOperation
	| NoopOperation
	| RetireOperation
	| UntrackOperation
	| UpdateOperation;
