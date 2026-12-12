import type { OpenCloudError } from "@bedrock-rbx/ocale";

import type { BadgeSpendQuote, DeferredCreate } from "../core/capacity-check.ts";
import type { DeclarationReport } from "../core/declaration-report.ts";
import type { ResourceKind, ResourceOutputs } from "../core/resources.ts";
import type { StartPlaceField } from "../core/start-place-yield.ts";
import type { UnconfirmedPaidCreate } from "../core/state.ts";
import type { ApplyError } from "../shell/apply-ops.ts";
import type { DeployError } from "../shell/deploy.ts";
import type { LiveCheck } from "../shell/read-live-state.ts";
import type { CodegenError } from "../shell/run-codegen.ts";
import type { ResourceKey, RobloxAssetId } from "../types/ids.ts";
import type { StateLockError } from "./state-lock-port.ts";

/**
 * Per-environment outcome event emitted after a deploy completes
 * successfully. Carries the environment name and the count of resources
 * present in the persisted state snapshot.
 *
 * @since 0.1.0
 */
export interface DeploySuccessEvent {
	/** The environment that finished reconciling. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "deploySuccess";
	/** Number of resources in the post-deploy state snapshot. */
	readonly resourceCount: number;
}

/**
 * Per-environment outcome event emitted when a deploy fails. Carries the
 * environment name and the full {@link DeployError} so a renderer can
 * delegate to the existing diagnostic helpers.
 *
 * @since 0.1.0
 */
export interface DeployFailureEvent {
	/** The environment whose deploy failed. */
	readonly environment: string;
	/** Stage-tagged failure reason returned by the shell `deploy` function. */
	readonly error: DeployError;
	/** Discriminator tag. */
	readonly kind: "deployFailure";
}

/**
 * Per-resource event emitted immediately before `applyOps` dispatches a
 * non-noop op to its driver. Adapters may render a "starting" line or
 * stay silent; the matching terminal event ({@link ResourceOpSucceededEvent}
 * or {@link ResourceOpFailedEvent}) fires when the driver settles.
 *
 * @since 0.1.0
 */
export interface ResourceOpStartedEvent {
	/** User-supplied resource key. */
	readonly key: ResourceKey;
	/** Stored name when retiring a resource. */
	readonly name?: string;
	/** Environment whose reconcile is running. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "resourceOpStarted";
	/** Operation type being dispatched. Noops never fire this event. */
	readonly opType: "create" | "retire" | "untrack" | "update";
	/** Update restores an out-of-band edit. */
	readonly reason?: "outOfBandEdit";
	/** Resource-kind discriminator (`gamePass`, `place`, ...). */
	readonly resourceKind: ResourceKind;
	/** Stored Roblox identifier when retiring a resource. */
	readonly robloxId?: string;
}

/**
 * Terminal event for a successful create op. The `resourceKind` discriminator
 * narrows `outputs` to the matching `ResourceOutputs<K>` shape so renderers
 * can read Roblox-assigned IDs without casts.
 *
 * @since 0.1.0
 */
export type ResourceOpSucceededCreateEvent = {
	[K in ResourceKind]: Readonly<{
		environment: string;
		key: ResourceKey;
		kind: "resourceOpSucceeded";
		opType: "create";
		outputs: ResourceOutputs<K>;
		resourceKind: K;
	}>;
}[ResourceKind];

/**
 * Terminal event for a successful update op. Carries the list of top-level
 * fields the diff flagged as changed so renderers can attribute the update.
 *
 * @since 0.1.0
 */
export interface ResourceOpSucceededUpdateEvent {
	/** User-supplied resource key. */
	readonly key: ResourceKey;
	/**
	 * Top-level field names whose values differed between desired and current.
	 */
	readonly changedFields: ReadonlyArray<string>;
	/** Environment whose reconcile is running. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "resourceOpSucceeded";
	/** Operation type. */
	readonly opType: "update";
	/** Update restored an out-of-band edit. */
	readonly reason?: "outOfBandEdit";
	/** Resource-kind discriminator. */
	readonly resourceKind: ResourceKind;
}

/**
 * Terminal event after a state-only untrack; no driver is called.
 *
 * @since 0.4.0
 */
export interface ResourceOpSucceededUntrackEvent extends ResourceManagementEndedEvent {
	/** Operation type. */
	readonly opType: "untrack";
}

/**
 * Terminal event after the live retirement steps succeed.
 *
 * @since 0.4.0
 */
export interface ResourceOpSucceededRetireEvent extends ResourceManagementEndedEvent {
	/** Operation type. */
	readonly opType: "retire";
	/**
	 * Present when the retired resource stays live on Roblox: a place or
	 * universe bedrock provisioned, which Open Cloud can hide but cannot
	 * delete.
	 * @since unreleased
	 */
	readonly staysLive?: true;
}

/**
 * Terminal event for a successful non-noop op. Sub-discriminated by `opType`
 * so a renderer can extract `outputs` (creates) or `changedFields` (updates)
 * without losing type narrowing.
 *
 * @since 0.1.0
 */
export type ResourceOpSucceededEvent =
	| ResourceOpSucceededCreateEvent
	| ResourceOpSucceededRetireEvent
	| ResourceOpSucceededUntrackEvent
	| ResourceOpSucceededUpdateEvent;

/**
 * Per-resource event emitted for each op the diff produced as a noop.
 * Noops never fire a `started`/terminal pair; this single event stands in
 * for the entire op so adapters can render a "unchanged" line.
 *
 * @since 0.1.0
 */
export interface ResourceOpNoopEvent {
	/** User-supplied resource key. */
	readonly key: ResourceKey;
	/** Environment whose reconcile is running. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "resourceOpNoop";
	/** Resource-kind discriminator. */
	readonly resourceKind: ResourceKind;
}

/**
 * Terminal event for a failed non-noop op. Carries the {@link ApplyError}
 * so a renderer can delegate to the existing apply-cause diagnostic helper.
 *
 * @since 0.1.0
 */
export interface ResourceOpFailedEvent {
	/** User-supplied resource key. */
	readonly key: ResourceKey;
	/** Stored name when retiring a resource. */
	readonly name?: string;
	/** Environment whose reconcile is running. */
	readonly environment: string;
	/** Apply error returned by `dispatchOp`. */
	readonly error: ApplyError;
	/** Discriminator tag. */
	readonly kind: "resourceOpFailed";
	/** Operation type that was being attempted. */
	readonly opType: "create" | "retire" | "untrack" | "update";
	/** Update attempted to restore an out-of-band edit. */
	readonly reason?: "outOfBandEdit";
	/** Resource-kind discriminator. */
	readonly resourceKind: ResourceKind;
	/** Stored Roblox identifier when retiring a resource. */
	readonly robloxId?: string;
}

/**
 * Aggregate footer event emitted after `applyOps` finishes (Phase 2 settled).
 * Fires unconditionally, including on partial failure; `durationMs` measures
 * apply time only (state-write time excluded).
 *
 * @since 0.1.0
 */
export interface ApplySummaryEvent {
	/** Count of successful create ops. */
	readonly created: number;
	/**
	 * Wall-clock duration between `applyOps` entry and Phase 2 resolution, in
	 * milliseconds.
	 */
	readonly durationMs: number;
	/** Environment whose reconcile is running. */
	readonly environment: string;
	/** Count of failed ops (any opType). */
	readonly failed: number;
	/** Discriminator tag. */
	readonly kind: "applySummary";
	/** Count of noop ops. */
	readonly noop: number;
	/** Count of successful live retirements. */
	readonly retired: number;
	/**
	 * Successful updates reverting edits, included in `updated`; absent when
	 * zero.
	 * @since 0.5.0
	 */
	readonly reverted?: number;
	/** Count of successful state-only untrack ops. */
	readonly untracked: number;
	/** Count of successful update ops. */
	readonly updated: number;
}

/**
 * Per-environment event emitted after `statePort.write` returns `Ok`.
 * Not emitted on write failure: the existing `deployFailure` event with
 * `kind: "stateWriteFailed"` runs the existing failure flow. The payload
 * carries no backend identity; renderers read the backend label from the
 * project config when constructing the rendered line.
 *
 * @since 0.1.0
 */
export interface StateWrittenEvent {
	/** Environment whose state snapshot was just persisted. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "stateWritten";
}

/**
 * Per-environment event emitted once, before anything is applied, when the
 * config turned locking off for a **Backend** that offers it. A deploy
 * running without exclusion because somebody asked for that says so; a
 * **Backend** that offers no exclusion to begin with emits nothing, having
 * nothing to report.
 *
 * @since 0.2.0
 */
export interface StateLockDisabledEvent {
	/** Environment being deployed without a hold. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "stateLockDisabled";
}

/**
 * Per-environment event emitted each time a locking **Backend** backs off
 * because another run holds the **Environment**. It fires once per backoff,
 * so a renderer can keep a queued deploy visible for as long as the wait
 * runs.
 *
 * `holder` is best effort: reading the current holder's record is exactly
 * what fails under contention, and acquisition keeps retrying without it.
 *
 * @since 0.2.0
 */
export interface StateLockWaitingEvent {
	/** Milliseconds spent waiting so far. */
	readonly elapsedMs: number;
	/** Environment whose hold is contended. */
	readonly environment: string;
	/** Who holds the environment, absent when the record was unreadable. */
	readonly holder?: string | undefined;
	/** Discriminator tag. */
	readonly kind: "stateLockWaiting";
	/** Milliseconds left before acquisition gives up. */
	readonly remainingMs: number;
}

/**
 * Per-environment event emitted when a locking **Backend** reports that it
 * could not keep the **Lease** on the hold a deploy is running under. The
 * hold is gone: another deploy may already have taken the **Environment**
 * over, and this deploy's **State** write is refused rather than allowed to
 * overwrite whatever that run recorded.
 *
 * @since 0.2.0
 */
export interface StateLockLeaseLostEvent {
	/** Environment whose hold was lost. */
	readonly environment: string;
	/** Why the **Backend** could not keep the lease. */
	readonly error: StateLockError;
	/** Discriminator tag. */
	readonly kind: "stateLockLeaseLost";
}

/**
 * Warning emitted when a run could not give its hold up. The reconcile's
 * own outcome is unchanged; a later run may wait for expiry or need explicit
 * lock recovery.
 *
 * @since 0.4.0
 */
export interface StateLockReleaseFailedEvent {
	/** Environment whose hold could not be released. */
	readonly environment: string;
	/** Why the release failed, including the backend's original detail. */
	readonly error: StateLockError;
	/** Discriminator tag. */
	readonly kind: "stateLockReleaseFailed";
}

/**
 * Error emitted when **Codegen** fails after a partial **Apply**. The
 * **Deploy** still fails with `applyFailed`, which carries the same error on
 * its `codegenFailure`; a **Codegen** failure after a full **Apply** success
 * is reported by `deployFailure` alone.
 *
 * @since 0.4.0
 */
export interface CodegenFailedEvent {
	/** Environment whose **Codegen** failed. */
	readonly environment: string;
	/** Why **Codegen** failed. */
	readonly error: CodegenError;
	/** Discriminator tag. */
	readonly kind: "codegenFailed";
}

/**
 * Persisted status of one temporary config declaration, emitted after a
 * deploy writes state.
 *
 * @since 0.4.0
 */
export interface DeclarationReportEvent {
	/** Environment whose deploy triggered this persisted-state report. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "declarationReport";
	/** Status of the declaration across every environment. */
	readonly report: DeclarationReport;
}

/**
 * Per-environment event emitted after a Deploy that left badge creates for a
 * later Deploy because the free badge quota could not cover them.
 *
 * @since 0.4.0
 */
export interface BadgeCreatesDeferredEvent {
	/** Badge creates left for a later Deploy, in Key order. */
	readonly deferred: ReadonlyArray<DeferredCreate>;
	/** Environment the Deploy ran against. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "badgeCreatesDeferred";
	/** The next 00:00 UTC, when the free badge quota resets. */
	readonly resetsAt: Date;
	/**
	 * What `--allow-spend` would pay for the deferred creates. Present only
	 * when the run gave no spend approval and the Environment sets a
	 * **Spend limit**.
	 *
	 * @since 0.5.0
	 */
	readonly spendQuote?: BadgeSpendQuote | undefined;
}

/**
 * Per-resource event emitted when a create failed with a 5xx, a network
 * failure or a timeout, yet Roblox had made the item: a second list showed
 * exactly one new item with the desired name. That item is recorded as the
 * create's result, and the create's terminal event reports success.
 *
 * @since 0.5.0
 */
export interface CreateRecoveredEvent {
	/** Config Key of the recovered create. */
	readonly key: ResourceKey;
	/** The failure the create answered with. */
	readonly cause: OpenCloudError;
	/** Environment whose reconcile is running. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "createRecovered";
	/** Resource-kind discriminator. */
	readonly resourceKind: "badge" | "developerProduct" | "gamePass";
	/** Roblox ID of the item recorded for the create. */
	readonly robloxId: string;
}

/**
 * Per-resource event emitted when a create failed with a 5xx, a network
 * failure or a timeout, and create recovery could not run because the live
 * check did not list the Kind before Apply (the live check was off, or it
 * could not list that Kind). Roblox may have made the item. The create's
 * terminal event still reports the failure.
 *
 * @since 0.5.0
 */
export interface CreateRecoveryUnavailableEvent {
	/** Config Key of the failed create. */
	readonly key: ResourceKey;
	/** The failure the create answered with. */
	readonly cause: OpenCloudError;
	/** Environment whose reconcile is running. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "createRecoveryUnavailable";
	/** Resource-kind discriminator. */
	readonly resourceKind: "badge" | "developerProduct" | "gamePass";
}

/**
 * Per-environment event emitted before any Operation when an `importId`
 * records an existing live item as Current state.
 *
 * @since 0.5.0
 */
export interface ResourceImportedEvent {
	/** Config Key the item is recorded under. */
	readonly key: ResourceKey;
	/** Environment the Deploy runs against. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "resourceImported";
	/** Kind of the imported item. */
	readonly resourceKind: ResourceKind;
	/** Roblox id of the imported item. */
	readonly robloxId: RobloxAssetId;
}

/**
 * Per-environment event emitted before any Operation when a Deploy that
 * allows Deferred creates skips the badge creates an **Unconfirmed paid
 * create** marks. Roblox may have made those badges and charged for them,
 * so the Deploy sends no create for them; its other creates go on.
 *
 * @since 0.5.0
 */
export interface UnconfirmedPaidCreatesSkippedEvent {
	/** The Unconfirmed paid creates whose Key the Deploy skipped. */
	readonly creates: ReadonlyArray<UnconfirmedPaidCreate>;
	/** Environment the Deploy runs against. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "unconfirmedPaidCreatesSkipped";
}

/**
 * Per-environment event emitted before any Operation when the universe's
 * start place declares a field the universe declares too. The universe value
 * goes live on the start place, so the Deploy does not write the place's own
 * value.
 *
 * @since 0.5.2
 */
export interface StartPlaceFieldSkippedEvent {
	/** Config Key of the start place. */
	readonly key: ResourceKey;
	/** Environment the Deploy runs against. */
	readonly environment: string;
	/** The place field the Deploy does not write. */
	readonly field: StartPlaceField;
	/** Discriminator tag. */
	readonly kind: "startPlaceFieldSkipped";
}

/**
 * Per-resource event emitted when an icon the Deploy uploaded is still under
 * moderation review. The Deploy does not wait for approval; players see the
 * icon once moderation approves it.
 *
 * @since 0.5.2
 */
export interface IconPendingModerationEvent {
	/** Config Key of the resource that carries the icon. */
	readonly key: ResourceKey;
	/** Environment the Deploy runs against. */
	readonly environment: string;
	/** Image asset ID moderation is reviewing. */
	readonly iconAssetId: RobloxAssetId;
	/** Discriminator tag. */
	readonly kind: "iconPendingModeration";
	/** Kind of the resource that carries the icon. */
	readonly resourceKind: "place" | "universe";
}

/**
 * Per-environment event emitted before any Operation when the check a
 * Deploy sends before its first create gets a reply that neither proves nor
 * disproves that the API key may create this Kind. The Deploy goes on.
 *
 * @since unreleased
 */
export interface CreateKeyCheckInconclusiveEvent {
	/** The reply's failure; absent when Roblox accepted the check. */
	readonly cause?: OpenCloudError;
	/** Environment the Deploy runs against. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "createKeyCheckInconclusive";
	/** The Kind the check is for. */
	readonly resourceKind: "place" | "universe";
}

/**
 * Discriminated union of progress events the CLI emits while a deploy
 * runs. The variant set is additive: future per-stage and per-resource
 * events land as new `kind` values without breaking existing adapters.
 *
 * @since 0.1.0
 */
export type ProgressEvent =
	| ApplySummaryEvent
	| BadgeCreatesDeferredEvent
	| CodegenFailedEvent
	| CreateKeyCheckInconclusiveEvent
	| CreateRecoveredEvent
	| CreateRecoveryUnavailableEvent
	| DeclarationReportEvent
	| DeployFailureEvent
	| DeploySuccessEvent
	| IconPendingModerationEvent
	| ResourceImportedEvent
	| ResourceOpFailedEvent
	| ResourceOpNoopEvent
	| ResourceOpStartedEvent
	| ResourceOpSucceededEvent
	| StartPlaceFieldSkippedEvent
	| StateLockDisabledEvent
	| StateLockLeaseLostEvent
	| StateLockReleaseFailedEvent
	| StateLockWaitingEvent
	| StateWrittenEvent
	| UnconfirmedPaidCreatesSkippedEvent
	| { readonly check: LiveCheck; readonly environment: string; readonly kind: "liveCheck" };

/**
 * Plugin contract for receiving deploy outcomes: the interface an adapter
 * (clack renderer, JSON logger, custom UI) implements to let the CLI hand
 * off events without re-implementing rendering logic.
 *
 * `ProgressPort` is a *driven* (secondary) port in hexagonal terms.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type { ProgressEvent, ProgressPort } from "@bedrock-rbx/core";
 *
 * let received: ReadonlyArray<ProgressEvent> = [];
 * const port: ProgressPort = {
 *     emit(event) {
 *         received = [...received, event];
 *     },
 * };
 *
 * port.emit({ environment: "production", kind: "deploySuccess", resourceCount: 3 });
 *
 * expect(received).toEqual([
 *     { environment: "production", kind: "deploySuccess", resourceCount: 3 },
 * ]);
 * ```
 */
export interface ProgressPort {
	/** Hand a single progress event to the adapter for rendering or logging. */
	emit(event: ProgressEvent): void;
}

/** Fields shared by the events that end management of a resource. */
interface ResourceManagementEndedEvent {
	/** Resource key. */
	readonly key: ResourceKey;
	/** Stored resource name. */
	readonly name: string;
	/** Environment whose reconcile is running. */
	readonly environment: string;
	/** Discriminator tag. */
	readonly kind: "resourceOpSucceeded";
	/** Kind of the resource. */
	readonly resourceKind: ResourceKind;
	/** Stored Roblox identifier. */
	readonly robloxId: string;
}
