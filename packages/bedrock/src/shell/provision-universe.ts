import { OpenCloudError, type Result } from "@bedrock-rbx/ocale";

import { savedUniverseId } from "../core/resolve-roblox-id.ts";
import { type ResourceCurrentState, UNIVERSE_SINGLETON_KEY } from "../core/resources.ts";
import type { ResolvedConfig } from "../core/schema.ts";
import { startPlaceStub, unboundStartPlaceKey } from "../core/start-place-binding.ts";
import type {
	BedrockState,
	StateError,
	StateRecord,
	UnconfirmedPaidCreate,
} from "../core/state.ts";
import { DEFAULT_TEMPLATE_PLACE_ID } from "../core/template-place.ts";
import { universeMarker } from "../core/unconfirmed-paid-creates.ts";
import { isUnknownCreateOutcome } from "../core/unknown-create-outcome.ts";
import type { ProgressPort } from "../ports/progress-port.ts";
import type { ProvisionedUniverse, ResourceDriver } from "../ports/resource-driver.ts";
import type { StatePort } from "../ports/state-port.ts";
import { asResourceKey, asRobloxAssetId, type RobloxAssetId } from "../types/ids.ts";
import { bindStartPlaceAsync } from "./bind-start-place.ts";
import type { MissingCredentialError } from "./build-state-port.ts";
import { checkCreateKeyAsync, type CreateKeyRejectedError } from "./check-create-key.ts";
import type { LiveCheckError } from "./read-live-state.ts";
import { unlessInterrupted } from "./unless-interrupted.ts";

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
	| LiveCheckError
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
	/**
	 * Builds the universe Driver, called only when a universe is created or
	 * read for its root place.
	 */
	readonly driver: () => Result<ResourceDriver<"universe">, MissingCredentialError>;
	/** The Environment the run deploys. */
	readonly environment: string;
	/** Reports a key check that neither proves nor disproves the scope. */
	readonly progress: ProgressPort;
	/**
	 * Aborts when an Interrupt gives up on in-flight requests; passed to the
	 * create request.
	 */
	readonly signal?: AbortSignal | undefined;
	/** Reads and writes the Environment's State. */
	readonly statePort: StatePort;
	/** Aborts at an Interrupt; no universe create is sent once it aborted. */
	readonly stop?: AbortSignal | undefined;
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
 * creating the universe when State tracks none. State that tracks places but
 * no universe refuses the create, since those places belong to a universe
 * bedrock does not know. The create is preceded by a check that the API key
 * may create universes. State is written at once with the new universe, and
 * with its root place as the `startPlace` entry's Output, so a later run
 * never creates the universe again. A create that ends without a known
 * result is never retried: State holds the universe, and every run stops
 * until the config names its ID. A start place entry that names no
 * `placeId` and that State does not track yet is bound to the root place of
 * a universe that already exists, so the Diff never creates it.
 *
 * @param inputs - The config, Environment, State, and universe Driver.
 * @returns The config with the universe ID filled in, or why the stage
 *   stopped the run.
 */
export async function provisionUniverseAsync(
	inputs: ProvisionUniverseInputs,
): Promise<Result<ResolvedConfig, ProvisionUniverseError>> {
	const { config, environment, statePort } = inputs;
	const { universe } = config;
	if (
		universe === undefined ||
		(universe.universeId !== undefined && unboundStartPlaceKey(config) === undefined)
	) {
		return { data: config, success: true };
	}

	const prior = await statePort.read(environment);
	if (!prior.success) {
		return { err: { cause: prior.err, kind: "stateReadFailed" }, success: false };
	}

	const tracked = prior.data.state?.resources.find(
		(resource): resource is ResourceCurrentState<"universe"> => resource.kind === "universe",
	);
	if (tracked === undefined) {
		return universe.universeId === undefined
			? createAndRecordAsync(inputs, prior.data)
			: bindAndRecordAsync(inputs, prior.data);
	}

	if (universe.universeId !== undefined) {
		return bindAndRecordAsync(inputs, prior.data);
	}

	const moved = movedAdoptedId(prior.data, tracked);
	return bindAndRecordAsync(
		{ ...inputs, config: withUniverseId(config, savedUniverseId(tracked)) },
		{ isChanged: moved !== prior.data, prior: moved },
	);
}

/**
 * Move the `universeId` of an adopted universe into its Outputs once the
 * config names none, so the universe stays managed as if a deploy had
 * created it. A universe whose Outputs hold the ID is left as it is.
 *
 * @param prior - The State read.
 * @param tracked - The universe State tracks.
 * @returns The State with the ID moved, or the State read when nothing moves.
 */
function movedAdoptedId(
	prior: StateRecord,
	tracked: ResourceCurrentState<"universe">,
): StateRecord {
	const { universeId, ...rest } = tracked;
	if (
		universeId === undefined ||
		prior.state === undefined ||
		tracked.outputs.universeId !== undefined
	) {
		return prior;
	}

	const moved: ResourceCurrentState<"universe"> = {
		...rest,
		outputs: { ...tracked.outputs, universeId },
	};
	return {
		...prior,
		state: {
			...prior.state,
			resources: prior.state.resources.map((resource) => {
				return resource === tracked ? moved : resource;
			}),
		},
	};
}

async function recordAsync(
	inputs: ProvisionUniverseInputs,
	{
		prior,
		recorded,
	}: { readonly prior: StateRecord; readonly recorded: ReadonlyArray<ResourceCurrentState> },
): Promise<Result<void, ProvisionUniverseError>> {
	const state: BedrockState = {
		...(prior.state ?? { environment: inputs.environment, version: 1 }),
		resources: [...recorded, ...(prior.state?.resources ?? [])],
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
 * Bind the start place to the universe's root place, and write State when
 * the bind or an earlier change to the State read needs it.
 *
 * @param inputs - The stage inputs, with the universe ID filled in.
 * @param read - The State to write from, and whether it already differs
 *   from the State read.
 * @returns The config, or why the stage stopped.
 */
async function bindAndRecordAsync(
	inputs: ProvisionUniverseInputs,
	read: StateRecord | { readonly isChanged: boolean; readonly prior: StateRecord },
): Promise<Result<ResolvedConfig, ProvisionUniverseError>> {
	const { isChanged, prior } = "prior" in read ? read : { isChanged: false, prior: read };
	const { config } = inputs;
	const bound = await bindStartPlaceAsync({
		config,
		resources: prior.state?.resources ?? [],
		universe: inputs.driver,
	});
	if (!bound.success) {
		return bound;
	}

	if (!isChanged && bound.data === undefined) {
		return { data: config, success: true };
	}

	const recorded = bound.data === undefined ? [] : [bound.data];
	const written = await recordAsync(inputs, { prior, recorded });
	return written.success ? { data: config, success: true } : written;
}

function withUniverseId(config: ResolvedConfig, universeId: RobloxAssetId): ResolvedConfig {
	return { ...config, universe: { ...config.universe, universeId } };
}

function orphanedPlacesError(
	places: ReadonlyArray<ResourceCurrentState>,
): UniverseProvisionFailedError {
	const keys = places.map(({ key }) => key).join(", ");
	return {
		cause: new OpenCloudError(
			`State tracks places (${keys}) but no universe, so bedrock will not create a universe for them. Untrack those places (retired: "untrack"), or import their universe by naming its universeId, then deploy again.`,
		),
		kind: "universeProvisionFailed",
	};
}

function templatePlaceId(config: ResolvedConfig): RobloxAssetId {
	const key = config.universe?.startPlace;
	const entry = key === undefined ? undefined : config.places?.[key];
	const template = entry?.templatePlaceId;
	return template === undefined ? DEFAULT_TEMPLATE_PLACE_ID : asRobloxAssetId(template);
}

/**
 * Build the universe Driver and check that the API key may create a
 * universe with it. Once an Interrupt stopped the run, no create follows.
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
	return checked.success ? unlessInterrupted(inputs.stop, { createUniverse }) : checked;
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

/**
 * Create the universe State does not track, unless State holds it or
 * tracks places with no universe, and record it at once.
 *
 * @param inputs - The stage inputs.
 * @param prior - The State read.
 * @returns The config with the new universe's ID, or why the stage stopped.
 */
async function createAndRecordAsync(
	inputs: ProvisionUniverseInputs,
	prior: StateRecord,
): Promise<Result<ResolvedConfig, ProvisionUniverseError>> {
	const held = universeMarker(prior.state);
	if (held !== undefined) {
		return { err: { creates: [held], kind: "unconfirmedPaidCreates" }, success: false };
	}

	const places = (prior.state?.resources ?? []).filter(({ kind }) => kind === "place");
	if (places.length > 0) {
		return { err: orphanedPlacesError(places), success: false };
	}

	const created = await createUniverseAsync(inputs);
	if (!created.success) {
		return created.err.kind === "unknownOutcome"
			? holdAsync(inputs, { prior, sentAt: created.err.sentAt })
			: { err: created.err, success: false };
	}

	const key = inputs.config.universe?.startPlace;
	const recorded = [
		universeStub(created.data),
		...(key === undefined
			? []
			: [startPlaceStub(asResourceKey(key), created.data.rootPlaceId)]),
	];
	const written = await recordAsync(inputs, { prior, recorded });
	return written.success
		? { data: withUniverseId(inputs.config, created.data.universeId), success: true }
		: written;
}
