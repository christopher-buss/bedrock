import { OpenCloudError, type Result } from "@bedrock-rbx/ocale";

import { savedUniverseId } from "../core/resolve-roblox-id.ts";
import { type ResourceCurrentState, UNIVERSE_SINGLETON_KEY } from "../core/resources.ts";
import type { ResolvedConfig } from "../core/schema.ts";
import type {
	BedrockState,
	StateError,
	StateRecord,
	UnconfirmedPaidCreate,
} from "../core/state.ts";
import { DEFAULT_TEMPLATE_PLACE_ID } from "../core/template-place.ts";
import { universeMarker } from "../core/unconfirmed-paid-creates.ts";
import { isUnknownCreateOutcome } from "../core/unconfirmed-place-create.ts";
import type { ProgressPort } from "../ports/progress-port.ts";
import type { ProvisionedUniverse, ResourceDriver } from "../ports/resource-driver.ts";
import type { StatePort } from "../ports/state-port.ts";
import { asResourceKey, asRobloxAssetId, type RobloxAssetId } from "../types/ids.ts";
import type { MissingCredentialError } from "./build-state-port.ts";
import { checkCreateKeyAsync, type CreateKeyRejectedError } from "./check-create-key.ts";

/**
 * Bedrock could not create the universe for a universe entry that names no
 * `universeId`. The Deploy ran no Operation and wrote no State.
 *
 * @since unreleased
 *
 * @example
 * ```ts
 * import { OpenCloudError } from "@bedrock-rbx/ocale";
 * import type { UniverseProvisionFailedError } from "@bedrock-rbx/core";
 *
 * const failure: UniverseProvisionFailedError = {
 *     cause: new OpenCloudError("Missing scope"),
 *     kind: "universeProvisionFailed",
 * };
 * expect(failure.kind).toBe("universeProvisionFailed");
 * ```
 */
export interface UniverseProvisionFailedError {
	/** Why the universe Driver could not create the universe. */
	readonly cause: OpenCloudError;
	/** Stage discriminator. */
	readonly kind: "universeProvisionFailed";
}

/** Why the universe provision stage stopped the run. */
export type ProvisionUniverseError =
	| CreateKeyRejectedError
	| MissingCredentialError
	| UniverseProvisionFailedError
	| { readonly cause: StateError; readonly kind: "stateReadFailed" }
	| {
			readonly cause: StateError;
			readonly kind: "stateWriteFailed";
			readonly unrecorded: ReadonlyArray<ResourceCurrentState>;
			readonly unsavedState: BedrockState;
	  }
	| {
			readonly creates: ReadonlyArray<UnconfirmedPaidCreate>;
			readonly kind: "unconfirmedPaidCreates";
	  };

/** Inputs of {@link provisionUniverseAsync}. */
export interface ProvisionUniverseInputs {
	/** The resolved config of the Environment. */
	readonly config: ResolvedConfig;
	/** Builds the universe Driver, called only when a universe is created. */
	readonly driver: () => Result<ResourceDriver<"universe">, MissingCredentialError>;
	/** The Environment the run deploys. */
	readonly environment: string;
	/** Reports a key check that neither proves nor disproves the scope. */
	readonly progress: ProgressPort;
	/** The Interrupt request signal, passed to the create request. */
	readonly signal?: AbortSignal | undefined;
	/** Reads and writes the Environment's State. */
	readonly statePort: StatePort;
}

/**
 * A universe create that ended without a known result: Roblox may have made
 * the universe.
 */
interface UnknownOutcome {
	readonly kind: "unknownOutcome";
	/** When the create was sent, as an ISO 8601 timestamp. */
	readonly sentAt: string;
}

/** A universe Driver that can create universes. */
type UniverseCreator = Required<Pick<ResourceDriver<"universe">, "createUniverse">>;

/**
 * Give a universe entry that names no `universeId` the ID of its universe,
 * creating the universe when State tracks none. The create is preceded by
 * a check that the API key may create universes. State is written at once
 * with the new universe, and with its root place as the `startPlace`
 * entry's Output, so a later run never creates the universe again. A
 * create that ends without a known result is never retried: State holds the
 * universe, and every run stops until the config names its ID.
 *
 * @param inputs - The config, Environment, State, and universe Driver.
 * @returns The config with the universe ID filled in, or why the stage
 *   stopped the run.
 */
export async function provisionUniverseAsync(
	inputs: ProvisionUniverseInputs,
): Promise<Result<ResolvedConfig, ProvisionUniverseError>> {
	const { config, environment, statePort } = inputs;
	if (config.universe === undefined || config.universe.universeId !== undefined) {
		return { data: config, success: true };
	}

	const prior = await statePort.read(environment);
	if (!prior.success) {
		return { err: { cause: prior.err, kind: "stateReadFailed" }, success: false };
	}

	return (
		(await trackedUniverseAsync(inputs, prior.data)) ?? provisionNewAsync(inputs, prior.data)
	);
}

/**
 * Move the `universeId` of an adopted universe into its Outputs in State
 * once the config names none, so the universe stays managed as if a deploy
 * had created it. A universe whose Outputs hold the ID is left as it is.
 *
 * @param inputs - The stage inputs.
 * @param read - The State read, and the universe it tracks.
 * @returns Success, or the State write failure.
 */
async function moveAdoptedIdAsync(
	inputs: ProvisionUniverseInputs,
	{
		saved,
		tracked,
	}: {
		readonly saved: StateRecord & { readonly state: BedrockState };
		readonly tracked: ResourceCurrentState<"universe">;
	},
): Promise<Result<void, ProvisionUniverseError>> {
	const { universeId, ...rest } = tracked;
	if (universeId === undefined || tracked.outputs.universeId !== undefined) {
		return { data: undefined, success: true };
	}

	const moved: ResourceCurrentState<"universe"> = {
		...rest,
		outputs: { ...tracked.outputs, universeId },
	};
	const state: BedrockState = {
		...saved.state,
		resources: saved.state.resources.map((resource) => {
			return resource === tracked ? moved : resource;
		}),
	};
	const written = await inputs.statePort.write(state, saved.version);
	return written.success
		? written
		: {
				err: {
					cause: written.err,
					kind: "stateWriteFailed",
					unrecorded: [],
					unsavedState: state,
				},
				success: false,
			};
}

function withUniverseId(config: ResolvedConfig, universeId: RobloxAssetId): ResolvedConfig {
	return { ...config, universe: { ...config.universe, universeId } };
}

/**
 * Take the universe State tracks, moving an adopted universe's ID into its
 * Outputs.
 *
 * @param inputs - The stage inputs.
 * @param prior - The State read.
 * @returns The config with the tracked universe's ID, the State write
 *   failure, or `undefined` when State tracks no universe.
 */
async function trackedUniverseAsync(
	inputs: ProvisionUniverseInputs,
	prior: StateRecord,
): Promise<Result<ResolvedConfig, ProvisionUniverseError> | undefined> {
	const saved = prior.state;
	const tracked = saved?.resources.find(
		(resource): resource is ResourceCurrentState<"universe"> => resource.kind === "universe",
	);
	if (saved === undefined || tracked === undefined) {
		return undefined;
	}

	const moved = await moveAdoptedIdAsync(inputs, {
		saved: { state: saved, version: prior.version },
		tracked,
	});
	return moved.success
		? { data: withUniverseId(inputs.config, savedUniverseId(tracked)), success: true }
		: moved;
}

function templatePlaceId(config: ResolvedConfig): RobloxAssetId {
	const key = config.universe?.startPlace;
	const entry = key === undefined ? undefined : config.places?.[key];
	const template = entry?.templatePlaceId;
	return template === undefined ? DEFAULT_TEMPLATE_PLACE_ID : asRobloxAssetId(template);
}

/**
 * Build the universe Driver and check that the API key may create a
 * universe with it.
 *
 * @param inputs - The stage inputs.
 * @returns The Driver's create, or why the stage stops before it.
 */
async function checkedCreatorAsync(
	inputs: ProvisionUniverseInputs,
): Promise<Result<UniverseCreator, ProvisionUniverseError>> {
	const driver = inputs.driver();
	if (!driver.success) {
		return driver;
	}

	const createUniverse = driver.data.createUniverse?.bind(driver.data);
	if (createUniverse === undefined) {
		return {
			err: {
				cause: new OpenCloudError("The universe Driver cannot create universes"),
				kind: "universeProvisionFailed",
			},
			success: false,
		};
	}

	const checked = await checkCreateKeyAsync({
		driver: driver.data,
		environment: inputs.environment,
		progress: inputs.progress,
		resourceKind: "universe",
	});
	return checked.success ? { data: { createUniverse }, success: true } : checked;
}

async function createUniverseAsync(
	inputs: ProvisionUniverseInputs,
): Promise<Result<ProvisionedUniverse, ProvisionUniverseError | UnknownOutcome>> {
	const creator = await checkedCreatorAsync(inputs);
	if (!creator.success) {
		return creator;
	}

	const groupId = inputs.config.universe?.groupId;
	const sentAt = new Date();
	const created = await creator.data.createUniverse(
		{
			...(groupId === undefined ? {} : { groupId }),
			templatePlaceId: templatePlaceId(inputs.config),
		},
		inputs.signal === undefined ? {} : { signal: inputs.signal },
	);
	if (created.success) {
		return created;
	}

	return {
		err: isUnknownCreateOutcome(created.err)
			? { kind: "unknownOutcome", sentAt: sentAt.toISOString() }
			: { cause: created.err, kind: "universeProvisionFailed" },
		success: false,
	};
}

/**
 * Record in State that a universe create ended without a known result, so
 * no later run creates a universe again, and stop the run.
 *
 * @param inputs - The stage inputs.
 * @param outcome - The State read before the create, and when it was sent.
 * @returns The stop that names the held universe, or the State write
 *   failure.
 */
async function holdAsync(
	inputs: ProvisionUniverseInputs,
	{ prior, sentAt }: { readonly prior: StateRecord; readonly sentAt: string },
): Promise<Result<never, ProvisionUniverseError>> {
	const held: UnconfirmedPaidCreate = {
		key: UNIVERSE_SINGLETON_KEY,
		name: UNIVERSE_SINGLETON_KEY,
		kind: "universe",
		sentAt,
	};
	const base = prior.state ?? { environment: inputs.environment, resources: [], version: 1 };
	const state: BedrockState = {
		...base,
		unconfirmedPaidCreates: [...(base.unconfirmedPaidCreates ?? []), held],
	};
	const written = await inputs.statePort.write(state, prior.version);
	return {
		err: written.success
			? { creates: [held], kind: "unconfirmedPaidCreates" }
			: { cause: written.err, kind: "stateWriteFailed", unrecorded: [], unsavedState: state },
		success: false,
	};
}

function universeStub(created: ProvisionedUniverse): ResourceCurrentState<"universe"> {
	return {
		key: UNIVERSE_SINGLETON_KEY,
		consoleEnabled: undefined,
		desktopEnabled: undefined,
		displayName: undefined,
		kind: "universe",
		mobileEnabled: undefined,
		outputs: { rootPlaceId: created.rootPlaceId, universeId: created.universeId },
		tabletEnabled: undefined,
		voiceChatEnabled: undefined,
		vrEnabled: undefined,
	};
}

function startPlaceStub(key: string, created: ProvisionedUniverse): ResourceCurrentState<"place"> {
	return {
		key: asResourceKey(key),
		description: undefined,
		displayName: undefined,
		fileHash: undefined,
		filePath: undefined,
		kind: "place",
		outputs: { placeId: created.rootPlaceId, versionNumber: undefined },
		serverSize: undefined,
	};
}

async function recordAsync(
	inputs: ProvisionUniverseInputs,
	{ created, prior }: { readonly created: ProvisionedUniverse; readonly prior: StateRecord },
): Promise<Result<void, ProvisionUniverseError>> {
	const key = inputs.config.universe?.startPlace;
	const resources = prior.state?.resources ?? [];
	const startTracked = resources.some(
		(resource) => resource.kind === "place" && resource.key === key,
	);
	const recorded = [
		universeStub(created),
		...(key === undefined || startTracked ? [] : [startPlaceStub(key, created)]),
	];
	const state: BedrockState = {
		...(prior.state ?? { environment: inputs.environment, version: 1 }),
		resources: [...recorded, ...resources],
	};
	const written = await inputs.statePort.write(state, prior.version);
	return written.success
		? written
		: {
				err: {
					cause: written.err,
					kind: "stateWriteFailed",
					unrecorded: recorded,
					unsavedState: state,
				},
				success: false,
			};
}

/**
 * Create the universe State does not track, unless State holds it, and
 * record it at once.
 *
 * @param inputs - The stage inputs.
 * @param prior - The State read.
 * @returns The config with the new universe's ID, or why the stage stopped.
 */
async function provisionNewAsync(
	inputs: ProvisionUniverseInputs,
	prior: StateRecord,
): Promise<Result<ResolvedConfig, ProvisionUniverseError>> {
	const held = universeMarker(prior.state);
	if (held !== undefined) {
		return { err: { creates: [held], kind: "unconfirmedPaidCreates" }, success: false };
	}

	const created = await createUniverseAsync(inputs);
	if (!created.success) {
		return created.err.kind === "unknownOutcome"
			? holdAsync(inputs, { prior, sentAt: created.err.sentAt })
			: { err: created.err, success: false };
	}

	const written = await recordAsync(inputs, { created: created.data, prior });
	return written.success
		? { data: withUniverseId(inputs.config, created.data.universeId), success: true }
		: written;
}
