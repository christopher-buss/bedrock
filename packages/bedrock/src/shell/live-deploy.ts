import type { Result } from "@bedrock-rbx/ocale";

import { flattenConfig } from "../core/flatten.ts";
import type { LiveSnapshot } from "../core/live-state.ts";
import { rebindCurrent } from "../core/rebind-current.ts";
import { type ResourceCurrentState, SOCIAL_LINK_FIELDS } from "../core/resources.ts";
import type { ResolvedConfig } from "../core/schema.ts";
import type { BedrockState, StateError, StateRecord } from "../core/state.ts";
import type { DriverRegistry } from "../ports/resource-driver.ts";
import type { StatePort } from "../ports/state-port.ts";
import type { DeployError } from "./deploy.ts";
import { type LiveCheck, type LiveCheckOptions, readLiveStateAsync } from "./read-live-state.ts";
import { readVisibilityCheckpointAsync } from "./read-visibility-checkpoint.ts";

interface Inputs extends LiveCheckOptions {
	readonly config: ResolvedConfig;
	readonly environment: string;
	readonly registry: DriverRegistry;
	readonly statePort: StatePort;
}
type Baseline = Pick<BedrockState, "pendingRebuild" | "realDisplay" | "resources"> & {
	readonly record: StateRecord;
};
interface LiveDeploy {
	readonly check: LiveCheck;
	readonly liveResources?: () => ReadonlyArray<ResourceCurrentState> | undefined;
	/** Complete live lists read before Apply, untracked items included. */
	readonly liveSnapshot: LiveSnapshot;
	readonly statePort: StatePort;
}

/**
 * Keep the saved observation and its version together. Disjoint stages reuse
 * the Live comparison; failed and withheld work retains saved State.
 * After a write attempt, later stages observe the backend or unsaved snapshot.
 * Managed local icon Outputs retain their saved IDs until upload succeeds.
 * @param inputs - The environment, saved State, and authenticated readers.
 * @returns A check report, the pre-Apply live lists, and a State port
 *   supplying the live baseline.
 */
export async function prepareLiveDeployAsync(
	inputs: Inputs,
): Promise<Result<LiveDeploy, DeployError>> {
	const baseline = await readBaselineAsync(inputs);
	if (!baseline.success) {
		return baseline;
	}

	const live = await readLiveStateAsync(inputs.registry, {
		...inputs,
		resources: baseline.data.resources,
	});
	if (!live.success) {
		return live;
	}

	return {
		data: {
			check: live.data.check,
			liveSnapshot: live.data.snapshot,
			...beforeFirstWrite(inputs, {
				baseline: baseline.data,
				resources: managedDeployResources(baseline.data.resources, live.data.resources),
			}),
		},
		success: true,
	};
}

/**
 * Keep the saved outputs of an icon-bearing resource. The universe still
 * takes its live start place, which the experience icon follows.
 *
 * @param saved - Resource as the state file recorded it.
 * @param live - The same resource refreshed from the live read, if read.
 * @returns The outputs the deploy diffs against.
 */
function savedIconOutputs(
	saved: ResourceCurrentState,
	live: ResourceCurrentState | undefined,
): ResourceCurrentState["outputs"] {
	return live?.kind === "universe"
		? { ...saved.outputs, rootPlaceId: live.outputs.rootPlaceId }
		: saved.outputs;
}

function managedDeployResources(
	current: ReadonlyArray<ResourceCurrentState>,
	refreshed: ReadonlyArray<ResourceCurrentState>,
): ReadonlyArray<ResourceCurrentState> {
	const clearable = new Set<string>(["privateServerPriceRobux", ...SOCIAL_LINK_FIELDS]);
	const liveResources = new Map(
		refreshed.map((resource) => [`${resource.kind}:${resource.key}`, resource]),
	);
	return current.map((saved) => {
		const live = liveResources.get(`${saved.kind}:${saved.key}`);
		// compareLiveState returns one resource for each saved one, so `live` is
		// set.
		/* v8 ignore next */
		const fields = new Map<string, unknown>(Object.entries(live ?? {}));
		// An unverified replacement must remain detectable after a failed Apply.
		if ("icon" in saved) {
			fields.set("outputs", savedIconOutputs(saved, live));
		}

		if (saved.kind !== "place" && saved.kind !== "universe") {
			return { ...saved, ...Object.fromEntries(fields) };
		}

		const values: ReadonlyMap<string, unknown> = new Map(Object.entries(saved));
		return {
			...saved,
			...Object.fromEntries(
				[...fields].filter(([field]) => {
					return (
						values.get(field) !== undefined ||
						(values.has(field) && clearable.has(field))
					);
				}),
			),
		};
	});
}

function hasReaders(inputs: Inputs): boolean {
	const { badge, developerProduct, gamePass, place, universe } = inputs.registry;
	return (
		inputs.live !== false &&
		([badge, developerProduct, gamePass, place, universe].some(
			(driver) => driver.list !== undefined,
		) ||
			place.read !== undefined ||
			universe.read !== undefined)
	);
}

async function readBaselineAsync(inputs: Inputs): Promise<Result<Baseline, DeployError>> {
	if (!hasReaders(inputs)) {
		return { data: { record: {}, resources: [] }, success: true };
	}

	const prior = await inputs.statePort.read(inputs.environment);
	if (!prior.success) {
		return { err: { cause: prior.err, kind: "stateReadFailed" }, success: false };
	}

	const rebound = rebindCurrent(flattenConfig(inputs.config), {
		...prior.data.state,
		orphanPolicy: inputs.config.orphans,
		resources: prior.data.state?.resources ?? [],
	});
	return rebound.success
		? { data: { ...rebound.data, record: prior.data }, success: true }
		: { err: { cause: rebound.err, kind: "buildDesiredFailed" }, success: false };
}

function withBaseline(
	read: Result<StateRecord, StateError>,
	baseline: Baseline,
): Result<StateRecord, StateError> {
	if (!read.success || read.data.state === undefined) {
		return read;
	}

	const state = { ...read.data.state, resources: baseline.resources };
	if (baseline.pendingRebuild !== undefined) {
		state.pendingRebuild = baseline.pendingRebuild;
	}

	if (baseline.realDisplay !== undefined) {
		state.realDisplay = baseline.realDisplay;
	}

	return { data: { ...read.data, state }, success: true };
}

async function readCheckpointAsync(
	inputs: Inputs,
	{
		checkpoint,
		environment,
	}: { readonly checkpoint: BedrockState | undefined; readonly environment: string },
): ReturnType<StatePort["read"]> {
	return checkpoint === undefined
		? inputs.statePort.read(environment)
		: readVisibilityCheckpointAsync({
				environment,
				reason: "State changed after the deployment checkpoint",
				state: checkpoint,
				statePort: inputs.statePort,
			});
}

/**
 * The live snapshot plus each resource an earlier stage of the run created.
 * The snapshot is read before the first stage, so it misses those; a later
 * stage compares them with the checkpoint and does not create them twice.
 *
 * @param live - Resources read live before the first stage.
 * @param checkpoint - The State an earlier stage of the run wrote, if any.
 * @returns The resources a stage compares its Desired state with.
 */
function withCreated(
	live: ReadonlyArray<ResourceCurrentState>,
	checkpoint: BedrockState | undefined,
): ReadonlyArray<ResourceCurrentState> {
	const read = new Set(live.map(({ key, kind }) => `${kind}:${key}`));
	const created = (checkpoint?.resources ?? []).filter(({ key, kind }) => {
		return !read.has(`${kind}:${key}`);
	});
	return [...live, ...created];
}

function beforeFirstWrite(
	inputs: Inputs,
	{
		baseline,
		resources,
	}: { readonly baseline: Baseline; readonly resources: ReadonlyArray<ResourceCurrentState> },
): Pick<LiveDeploy, "liveResources" | "statePort"> {
	if (!hasReaders(inputs)) {
		return { statePort: inputs.statePort };
	}

	let writeAttempted = false;
	let checkpoint: BedrockState | undefined;
	async function readAsync(environment: string): ReturnType<StatePort["read"]> {
		const read = await readCheckpointAsync(inputs, { checkpoint, environment });
		return writeAttempted || !read.success
			? read
			: withBaseline({ data: baseline.record, success: true }, baseline);
	}

	async function writeAsync(
		...args: Parameters<StatePort["write"]>
	): ReturnType<StatePort["write"]> {
		writeAttempted = true;
		const written = await inputs.statePort.write(...args);
		// A failed write aborts later stages and carries its unsaved snapshot.
		[checkpoint] = args;

		return written;
	}

	return {
		liveResources: () => withCreated(resources, checkpoint),
		statePort: { read: readAsync, write: writeAsync },
	};
}
