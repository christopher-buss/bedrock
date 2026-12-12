import type { Result } from "@bedrock-rbx/ocale";

import type { Except } from "type-fest";

import type { DeferredCreate } from "../core/capacity-check.ts";
import type { Operation } from "../core/operations.ts";
import { resolvePlaceId } from "../core/resolve-roblox-id.ts";
import type { ResourceCurrentState, ResourceRealDisplay } from "../core/resources.ts";
import type {
	BedrockState,
	StateError,
	StateVersion,
	UnconfirmedPaidCreate,
} from "../core/state.ts";
import { unconfirmedPlaceMarker } from "../core/unconfirmed-paid-creates.ts";
import { UnconfirmedPlaceCreateError } from "../core/unconfirmed-place-create.ts";
import type { ProgressPort } from "../ports/progress-port.ts";
import type { DriverRegistry } from "../ports/resource-driver.ts";
import type { StatePort } from "../ports/state-port.ts";
import type { ResourceKey, Sha256Hex } from "../types/ids.ts";
import { type AggregateApplyError, applyOpsUntilInterruptAsync } from "./apply-ops.ts";
import { deferCostRefusals, withoutCostRefusalFailures } from "./defer-cost-refusals.ts";
import { watchInterrupt } from "./interrupt.ts";
import { recordCreates } from "./record-creates.ts";

/**
 * Outcome of a single apply → snapshot → write pass. `merged` is the
 * cumulative snapshot persisted by this pass; a caller threads
 * `merged.resources` into a later pass as the next `priorResources`
 * baseline, and passes the triple to the deploy-level `finalize`.
 */
export interface ReconcilePass {
	/**
	 * The `applyOps` outcome: survivors on success, survivors + failures on
	 * error.
	 */
	readonly applied: Result<ReadonlyArray<ResourceCurrentState>, AggregateApplyError>;
	/**
	 * The badge creates Roblox refused for cost in this pass, as Deferred
	 * creates. Never written to **State**.
	 */
	readonly deferred: ReadonlyArray<DeferredCreate>;
	/**
	 * Cumulative snapshot built from `priorResources` plus this pass's
	 * survivors.
	 */
	readonly merged: BedrockState;
	/**
	 * The state-write outcome; carries `merged` as the unsaved snapshot on
	 * failure.
	 */
	readonly written: Result<void, StateError>;
}

/**
 * Place keys to record as owing a rebuild, or a resolver computing them from
 * the pass's survivors. The resolver form runs after `applyOps`, so a caller
 * can clear the marker only for the places that actually applied; a failed or
 * withheld (noop) place is absent from the survivors and keeps its marker.
 */
type PendingRebuildInput =
	| ((survivors: ReadonlyArray<ResourceCurrentState>) => ReadonlySet<ResourceKey>)
	| ReadonlySet<ResourceKey>;

/**
 * Inputs for a single {@link applyAndPersistAsync} pass. `priorResources` is
 * the cumulative baseline the pass folds its survivors into before writing, so
 * a later pass receives the previous pass's `merged.resources` here.
 */
interface ApplyAndPersistInputs {
	/**
	 * Count the badge creates Roblox refuses for cost as Deferred creates, not
	 * failures. Omit to keep them as failures.
	 */
	readonly allowDeferredCreates?: boolean | undefined;
	/**
	 * Optional per-key artifact bytes forwarded to `applyOps` as apply
	 * context.
	 */
	readonly artifacts?: ReadonlyMap<ResourceKey, Uint8Array>;
	/**
	 * Codegen fingerprint to stamp onto the persisted snapshot. Omit (or pass
	 * `undefined`) to leave the field off; a caller threads the stored hash
	 * through to preserve it. Stamped only when the pass fully applies: a
	 * partial failure drops the hash.
	 */
	readonly codegenHash?: Sha256Hex | undefined;
	/** Environment name threaded into `applyOps` reporting and the snapshot. */
	readonly environment: string;
	/**
	 * Version the caller's `read` observed, which fences the write against
	 * that exact record. Omit to overwrite unconditionally, which is what a
	 * backend with no version primitive offers.
	 */
	readonly expectedVersion?: StateVersion | undefined;
	/**
	 * Aborts to end the grace period of an **Interrupt** at once; ignored
	 * until `signal` aborts.
	 */
	readonly interruptGraceEnd?: AbortSignal | undefined;
	/** Live values accepted only for noops selected by this pass. */
	readonly noopResources?: ReadonlyArray<ResourceCurrentState> | undefined;
	/** Subset of reconcile ops applied in this pass, in declaration order. */
	readonly ops: ReadonlyArray<Operation>;
	/**
	 * Place keys to record as owing a rebuild, or a resolver computing them
	 * from the pass's survivors. Stamped onto the persisted snapshot when
	 * non-empty; an empty or absent set leaves the marker off.
	 */
	readonly pendingRebuild?: PendingRebuildInput;
	/**
	 * Resources already persisted; survivors merge on top and explicit
	 * successful retire and untrack operations drop their matching entries.
	 */
	readonly priorResources: ReadonlyArray<ResourceCurrentState>;
	/** Sink for per-resource, summary, and `stateWritten` progress events. */
	readonly progress: ProgressPort;
	/**
	 * Real (pre-redaction) display values for redacted resources, keyed by the
	 * `kind:key` composite. Stamped onto the persisted snapshot when non-empty;
	 * never read by the apply or diff path. Omit when nothing is redacted.
	 */
	readonly realDisplay?: Readonly<Record<string, ResourceRealDisplay>>;
	/** Per-kind driver table consulted for create / update dispatch. */
	readonly registry: DriverRegistry;
	/**
	 * Aborts to start an **Interrupt**: no new Operation starts, in-flight
	 * requests get a grace period, and the pass then writes what finished.
	 */
	readonly signal?: AbortSignal | undefined;
	/** Backend the cumulative snapshot is written to. */
	readonly statePort: StatePort;
	/**
	 * Reads the **Unconfirmed paid creates** to stamp onto the persisted
	 * snapshot, after Apply. Omit to leave the field off.
	 */
	readonly unconfirmedPaidCreates?: () => ReadonlyArray<UnconfirmedPaidCreate>;
}

interface SnapshotInputs {
	readonly applied: Result<ReadonlyArray<ResourceCurrentState>, AggregateApplyError>;
	readonly codegenHash: Sha256Hex | undefined;
	readonly dropped: ReadonlySet<string>;
	readonly environment: string;
	readonly pendingRebuild: ReadonlySet<ResourceKey> | undefined;
	readonly priorResources: ReadonlyArray<ResourceCurrentState>;
	readonly realDisplay: Readonly<Record<string, ResourceRealDisplay>> | undefined;
	readonly unconfirmed: ReadonlyArray<UnconfirmedPaidCreate>;
}

/**
 * Apply one subset of reconcile ops, fold the survivors into the prior
 * resources, and persist the cumulative snapshot. Returns the apply
 * outcome, the merged snapshot, and the write outcome so a caller can
 * `finalize` the pass and thread `merged.resources` into a later pass as
 * the new `priorResources` baseline. Emits `stateWritten` after a
 * successful write.
 *
 * Invoking it more than once over disjoint op subsets accumulates one
 * cumulative snapshot across the writes; a single-pass deploy calls it once.
 *
 * @param inputs - The op subset, the prior-resource baseline, the version
 *   the write is fenced against, and the registry, state port, and progress
 *   port the pass drives.
 * @returns The apply, snapshot, and write outcomes for the pass.
 */
export async function applyAndPersistAsync(inputs: ApplyAndPersistInputs): Promise<ReconcilePass> {
	const { allowDeferredCreates = false, environment, progress, statePort } = inputs;
	const reporting = {
		environment,
		progress: allowDeferredCreates ? withoutCostRefusalFailures(progress) : progress,
	};
	const creates = recordCreates({
		environment,
		expectedVersion: inputs.expectedVersion,
		snapshot: (recorded) => unfinishedSnapshot(inputs, recorded),
		statePort,
	});
	const outcome = await applyWatchingAsync(inputs.ops, {
		artifacts: inputs.artifacts,
		graceEnd: inputs.interruptGraceEnd,
		onCreated: creates.onCreated,
		registry: inputs.registry,
		reporting,
		signal: inputs.signal,
	});
	const { applied, deferred } = deferCostRefusals(outcome, allowDeferredCreates);
	const merged = finishedSnapshot(inputs, { applied, recorded: creates.recorded });

	const written = await statePort.write(merged, creates.version());
	if (written.success) {
		progress.emit({ environment, kind: "stateWritten" });
	}

	return { applied, deferred, merged, written };
}

function mergeResources(
	pre: ReadonlyArray<ResourceCurrentState>,
	applied: ReadonlyArray<ResourceCurrentState>,
): ReadonlyArray<ResourceCurrentState> {
	// Later entries win on key collision; the Map keeps each key at its
	// first-seen position, so prior resources hold their slot and applied
	// survivors override in place, with applied-only keys appended.
	const byKey = new Map(
		[...pre, ...applied].map((resource) => [`${resource.kind}:${resource.key}`, resource]),
	);
	return [...byKey.values()];
}

function settleNoops(
	ops: ReadonlyArray<Operation>,
	{
		current,
		live = [],
	}: {
		readonly current: ReadonlyArray<ResourceCurrentState>;
		readonly live: ReadonlyArray<ResourceCurrentState> | undefined;
	},
): ReadonlyArray<ResourceCurrentState> {
	const selected = new Set(
		ops.filter((op) => op.type === "noop").map((op) => `${op.kind}:${op.key}`),
	);
	return mergeResources(
		current,
		live.filter((resource) => selected.has(`${resource.kind}:${resource.key}`)),
	);
}

/**
 * The State entry of a retired universe's root place, which the universe's
 * retirement renamed and which leaves State with it.
 *
 * @param current - Current state of a resource whose management ended.
 * @param priorResources - Resources saved before the pass.
 * @returns The entry key of the root place, when `current` is a universe.
 */
function retiredRootPlaceKeys(
	current: ResourceCurrentState,
	priorResources: ReadonlyArray<ResourceCurrentState>,
): ReadonlyArray<string> {
	return priorResources
		.filter((resource) => {
			return (
				current.kind === "universe" &&
				resource.kind === "place" &&
				resolvePlaceId(resource, resource) === current.outputs.rootPlaceId
			);
		})
		.map((resource) => `place:${resource.key}`);
}

function droppedEntries(
	ops: ReadonlyArray<Operation>,
	{
		applied,
		priorResources,
	}: {
		readonly applied: Result<ReadonlyArray<ResourceCurrentState>, AggregateApplyError>;
		readonly priorResources: ReadonlyArray<ResourceCurrentState>;
	},
): ReadonlySet<string> {
	const survivors = applied.success ? applied.data : applied.err.applied;
	function isApplied(op: Extract<Operation, { readonly type: "retire" }>): boolean {
		return survivors.some((entry) => entry.kind === op.current.kind && entry.key === op.key);
	}

	const ended = ops.filter(
		(op): op is Extract<Operation, { readonly type: "retire" | "untrack" }> => {
			return op.type === "untrack" || (op.type === "retire" && isApplied(op));
		},
	);
	// The universe stays in State while a place retirement in the pass failed,
	// so the next run still has Drivers for that place and retires again.
	const isPlaceRetireFailed = ops.some((op) => {
		return op.type === "retire" && op.current.kind === "place" && !isApplied(op);
	});
	return new Set([
		...ended
			.filter((op) => !isPlaceRetireFailed || op.current.kind !== "universe")
			.map((op) => `${op.current.kind}:${op.key}`),
		...ended.flatMap((op) => retiredRootPlaceKeys(op.current, priorResources)),
	]);
}

function resolvePendingRebuild(
	pendingRebuild: PendingRebuildInput | undefined,
	applied: Result<ReadonlyArray<ResourceCurrentState>, AggregateApplyError>,
): ReadonlySet<ResourceKey> | undefined {
	if (typeof pendingRebuild !== "function") {
		return pendingRebuild;
	}

	// Resolve from the survivors so a caller clears the marker only for places
	// that actually applied; failed and withheld places are absent and keep it.
	return pendingRebuild(applied.success ? applied.data : applied.err.applied);
}

function scopeRealDisplay(
	realDisplay: Readonly<Record<string, ResourceRealDisplay>> | undefined,
	resources: ReadonlyArray<ResourceCurrentState>,
): Readonly<Record<string, ResourceRealDisplay>> {
	// Drop real-display entries whose resource is not in the persisted snapshot,
	// keeping `realDisplay` aligned with `resources` across adapters: a file
	// adapter co-locates only matching siblings, so an in-memory adapter must
	// not retain orphan keys for resources a partial apply dropped.
	if (realDisplay === undefined) {
		return {};
	}

	const present = new Set(resources.map((resource) => `${resource.kind}:${resource.key}`));
	return Object.fromEntries(Object.entries(realDisplay).filter(([key]) => present.has(key)));
}

function buildSnapshot({
	applied,
	codegenHash,
	dropped,
	environment,
	pendingRebuild,
	priorResources,
	realDisplay,
	unconfirmed,
}: SnapshotInputs): BedrockState {
	const appliedResources = applied.success ? applied.data : applied.err.applied;
	const resources = mergeResources(priorResources, appliedResources).filter(
		(resource) => !dropped.has(`${resource.kind}:${resource.key}`),
	);
	const pending = new Set(
		[...(pendingRebuild ?? [])].filter((key) => !dropped.has(`place:${key}`)),
	);
	const marker = pending.size === 0 ? {} : { pendingRebuild: pending };
	const scoped = scopeRealDisplay(realDisplay, resources);
	const real = Object.keys(scoped).length === 0 ? {} : { realDisplay: scoped };
	// Advance the fingerprint only when every op in the pass applied: a failed
	// republish must not record that the place was rebuilt against the emitted
	// source, so the hash is dropped and the next deploy re-detects the change.
	const hash = codegenHash === undefined || !applied.success ? {} : { codegenHash };

	return {
		...hash,
		environment,
		...marker,
		...real,
		resources,
		...(unconfirmed.length === 0 ? {} : { unconfirmedPaidCreates: unconfirmed }),
		version: 1,
	};
}

/**
 * The place creates of the pass that ended without a known result, as
 * markers that hold their Keys.
 *
 * @param applied - The apply outcome.
 * @returns One marker per unconfirmed place create.
 */
function unconfirmedPlaces(
	applied: ReconcilePass["applied"],
): ReadonlyArray<UnconfirmedPaidCreate> {
	return applied.success
		? []
		: applied.err.failures.flatMap((failure) => {
				return failure.kind === "driverFailure" &&
					failure.cause instanceof UnconfirmedPlaceCreateError
					? [unconfirmedPlaceMarker(failure.cause)]
					: [];
			});
}

/**
 * The snapshot the pass writes once Apply settles: the prior resources and
 * the creates recorded during Apply, with the survivors folded in.
 *
 * @param inputs - The pass's inputs.
 * @param outcome - The apply outcome and the creates recorded during it.
 * @returns The snapshot to write.
 */
function finishedSnapshot(
	inputs: ApplyAndPersistInputs,
	{
		applied,
		recorded,
	}: {
		readonly applied: ReconcilePass["applied"];
		readonly recorded: ReadonlyArray<ResourceCurrentState>;
	},
): BedrockState {
	return buildSnapshot({
		applied,
		codegenHash: inputs.codegenHash,
		dropped: droppedEntries(inputs.ops, { applied, priorResources: inputs.priorResources }),
		environment: inputs.environment,
		pendingRebuild: resolvePendingRebuild(inputs.pendingRebuild, applied),
		priorResources: settleNoops(inputs.ops, {
			current: mergeResources(inputs.priorResources, recorded),
			live: inputs.noopResources,
		}),
		realDisplay: inputs.realDisplay,
		unconfirmed: [...(inputs.unconfirmedPaidCreates?.() ?? []), ...unconfirmedPlaces(applied)],
	});
}

/**
 * Apply `ops`, watching `signal` for an **Interrupt** for as long as the
 * apply runs.
 *
 * @param ops - The Operations to apply.
 * @param inputs - The artifacts, registry, reporting, create hook, the
 *   Interrupt signal, and the signal that ends its grace period.
 * @returns The apply outcome.
 */
async function applyWatchingAsync(
	ops: ApplyAndPersistInputs["ops"],
	{
		artifacts,
		graceEnd,
		onCreated,
		registry,
		reporting,
		signal,
	}: Except<Parameters<typeof applyOpsUntilInterruptAsync>[1], "interrupt"> & {
		readonly graceEnd: AbortSignal | undefined;
		readonly signal: AbortSignal | undefined;
	},
): ReturnType<typeof applyOpsUntilInterruptAsync> {
	const interrupt = signal === undefined ? undefined : watchInterrupt(signal, graceEnd);
	try {
		return await applyOpsUntilInterruptAsync(ops, {
			artifacts,
			interrupt,
			onCreated,
			registry,
			reporting,
		});
	} finally {
		interrupt?.dispose();
	}
}

/**
 * The snapshot to write while the pass still runs: the prior resources with
 * the creates recorded so far. No codegen fingerprint is claimed and every
 * place owing a rebuild keeps its marker, as the pass has not finished.
 *
 * @param inputs - The pass's inputs.
 * @param recorded - The creates recorded so far.
 * @returns The snapshot to write.
 */
function unfinishedSnapshot(
	inputs: ApplyAndPersistInputs,
	recorded: ReadonlyArray<ResourceCurrentState>,
): BedrockState {
	const nothingApplied = { data: [], success: true } as const;
	return buildSnapshot({
		applied: nothingApplied,
		codegenHash: undefined,
		dropped: new Set(),
		environment: inputs.environment,
		pendingRebuild: resolvePendingRebuild(inputs.pendingRebuild, nothingApplied),
		priorResources: mergeResources(inputs.priorResources, recorded),
		realDisplay: inputs.realDisplay,
		unconfirmed: inputs.unconfirmedPaidCreates?.() ?? [],
	});
}
