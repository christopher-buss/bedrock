/* eslint-disable max-lines -- deploy orchestration shell; the reconcile pipeline and its dependency resolution are one cohesive module. */
import type { Credential, Result } from "@bedrock-rbx/ocale";

import { readFile as nodeReadFile } from "node:fs/promises";
import process from "node:process";
import type { Except } from "type-fest";

import { createDefaultProgressAdapter } from "../adapters/clack-progress-adapter.ts";
import { createFsCodegenWriter } from "../adapters/fs-codegen-writer.ts";
import type { GistFetch } from "../adapters/gist-state-adapter.ts";
import { createNoOpProgressAdapter } from "../adapters/no-op-progress-adapter.ts";
import { isVerboseEnvironmentValue } from "../cli/parse-options.ts";
import { annotateReverts } from "../core/annotate-reverts.ts";
import {
	allowsDeferredCreates,
	badgeCreatesIn,
	type BadgeQuotaExceededError,
	type BadgeSpendQuote,
	type DeferredCreate,
	inKeyOrder,
	nextFreeBadgeQuotaReset,
	spendLimitOf,
} from "../core/capacity-check.ts";
import { type Emitter, isCodegenEnabled } from "../core/codegen.ts";
import type { ConfigError } from "../core/config-error.ts";
import { createDefaultEmitter, resolveCodegenOutputDirectory } from "../core/default-emitter.ts";
import { environmentPrefix } from "../core/environment-prefix.ts";
import { safeStringify } from "../core/error-chain.ts";
import { flattenConfig } from "../core/flatten.ts";
import type { ResourceDesiredInput, RetiredInput } from "../core/flatten.ts";
import { universeKind } from "../core/kinds/universe.ts";
import type { LiveSnapshot } from "../core/live-state.ts";
import { guardCreatesByName, NAME_GUARDED_KINDS } from "../core/name-guard.ts";
import { needsArtifact } from "../core/needs-artifact.ts";
import type { Operation } from "../core/operations.ts";
import { placesNeedingApiKey } from "../core/places-needing-api-key.ts";
import { EMPTY_PLUGIN_REGISTRY, type PluginRegistry } from "../core/plugin-registry.ts";
import { prepareReconcile } from "../core/prepare-reconcile.ts";
import { withoutProvisionedFiles, withoutTrackedProvisions } from "../core/provisioned-place.ts";
import { savedUniverseId } from "../core/resolve-roblox-id.ts";
import { resolveStateConfig, type StateNotConfiguredError } from "../core/resolve-state-config.ts";
import type {
	ResourceCurrentState,
	ResourceDesiredState,
	ResourceRealDisplay,
} from "../core/resources.ts";
import { isProvisionedUniverse } from "../core/retired-place.ts";
import type { Config, ResolvedConfig } from "../core/schema.ts";
import {
	type IncompleteBadgeEntryError,
	type IncompletePassEntryError,
	type IncompletePlaceEntryError,
	type IncompleteProductEntryError,
	type IncompleteUniverseEntryError,
	resolveEnvironment,
	type UnknownEnvironmentError,
} from "../core/select-environment.ts";
import type {
	BedrockState,
	StateError,
	StateRecord,
	StateVersion,
	UnconfirmedPaidCreate,
} from "../core/state.ts";
import { holdsPlace, settledUniverseMarkers } from "../core/unconfirmed-paid-creates.ts";
import type { CodegenWriterPort } from "../ports/codegen-writer.ts";
import type { BadgeCreatesDeferredEvent, ProgressPort } from "../ports/progress-port.ts";
import type { DriverRegistry, ResourceDriver } from "../ports/resource-driver.ts";
import type { StateLockError, StateLockHold, StateLockPort } from "../ports/state-lock-port.ts";
import type { StatePort } from "../ports/state-port.ts";
import type { ResourceKey, Sha256Hex } from "../types/ids.ts";
import type { AggregateApplyError } from "./apply-ops.ts";
import { withPaymentSource } from "./badge-payment-source.ts";
import {
	buildDefaultRegistry,
	buildUniverseDriver,
	type RegistryConfigError,
} from "./build-default-registry.ts";
import { buildDesired, type BuildDesiredError } from "./build-desired.ts";
import {
	buildStateBackend,
	type MissingCredentialError,
	type PluginStateBackendError,
	type StateBackend,
	type UnsupportedBackendError,
} from "./build-state-port.ts";
import { type CapacityPlan, checkCapacityAsync, type SpendPlan } from "./check-capacity.ts";
import { checkPlaceKeyAsync, type CreateKeyRejectedError } from "./check-create-key.ts";
import {
	checkUniverseOwnerAsync,
	type UniverseOwnerMismatchError,
} from "./check-universe-owner.ts";
import { importIntoStatePortAsync } from "./import-live.ts";
import { prepareLiveDeployAsync } from "./live-deploy.ts";
import { type LoadConfigOptions, type LoadedProject, loadProjectAsync } from "./load-config.ts";
import { type BadgeSpend, paidBadgeCreates, type PayingBadgeDriver } from "./paid-badge-creates.ts";
import { provisionUniverseAsync, type UniverseProvisionFailedError } from "./provision-universe.ts";
import { createEnvironmentStateReader } from "./read-environment-state.ts";
import { guardReads, guardRegistry } from "./read-guard.ts";
import type {
	LiveCheck,
	LiveCheckError,
	LiveCheckOptions,
	OutOfBandEditsError,
} from "./read-live-state.ts";
import { type ReconcileOutcome, withDeferred } from "./reconcile-outcome.ts";
import { applyAndPersistAsync, type ReconcilePass } from "./reconcile-pass.ts";
import { recoverCreates } from "./recover-creates.ts";
import { reportDeclarationsAsync } from "./report-declarations.ts";
import { type CodegenError, runCodegenAsync } from "./run-codegen.ts";
import { type RunInterrupt, watchRunInterrupt } from "./run-interrupt.ts";
import { runVisibilityStageAsync } from "./run-visibility-stage.ts";
import { serialBadgeCreates } from "./serial-badge-creates.ts";
import { yieldStartPlaceAsync } from "./yield-start-place.ts";

/** The result of a run an **Interrupt** stopped before Apply. */
const INTERRUPTED = { err: { kind: "interrupted" }, success: false } as const;

/**
 * Failures an **Interrupt** before Apply does not replace, as each names what
 * the operator must do next.
 */
const KEPT_ON_INTERRUPT: ReadonlySet<DeployError["kind"]> = new Set([
	"stateWriteFailed",
	"unconfirmedPaidCreates",
]);

/**
 * Build step a fused deploy invokes between its provision and publish stages,
 * once per target environment. It runs after codegen rewrites source and must
 * (re)write each declared place's artifact at its configured `filePath`; the
 * publish stage then uploads from disk, skipping any place whose file hash
 * already matches state. Supplied programmatically because a function cannot
 * round-trip through a config file; the CLI supplies one that spawns the
 * project's `.bedrock/build.ts` override. A throw aborts the deploy with a
 * `buildFailed` error, leaving the checkpoint marker in place for the next
 * run.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type { BuildStep } from "@bedrock-rbx/core";
 *
 * const built: Array<string> = [];
 * const build: BuildStep = ({ environment }) => {
 *     built.push(`build places/start.rbxl for ${environment}`);
 * };
 *
 * return Promise.resolve(build({ environment: "production" })).then(() => {
 *     expect(built).toStrictEqual(["build places/start.rbxl for production"]);
 * });
 * ```
 */
export type BuildStep = (input: { readonly environment: string }) => Promise<void> | void;

/**
 * How a run gets its driver registry: a ready `registry`, or a `credential`
 * the default registry builds its Open Cloud clients from. Not both.
 *
 * @since 0.4.0
 */
export type RegistrySource =
	| {
			/**
			 * Authentication for every Open Cloud client of the
			 * default-constructed registry. When given, `BEDROCK_API_KEY` is
			 * not read. Pass `credential` or set `BEDROCK_API_KEY`.
			 */
			readonly credential?: Credential | undefined;
			readonly registry?: never;
	  }
	| {
			readonly credential?: never;
			/**
			 * Per-kind driver table consulted for create / update dispatch.
			 * Default-constructed from `credential` or `BEDROCK_API_KEY` when
			 * omitted.
			 */
			readonly registry?: DriverRegistry;
	  };

/**
 * Inputs for `deploy`. Every field except `environment` is optional;
 * omitted dependencies are default-constructed from the project config
 * and the environment variables `BEDROCK_GITHUB_TOKEN` and `BEDROCK_API_KEY`.
 *
 * @since 0.1.0
 */
export type DeployOptions = DeployOptionsBase & RegistrySource;

/**
 * Inputs for `provision`, the asset stage of a decomposed deploy. Mirrors the
 * relevant slice of {@link DeployOptions} minus the place-stage seam: there is
 * no `build` (provision neither builds nor publishes a place). The codegen
 * `emit`/`codegenWriter` seams remain because provision runs the emitter.
 *
 * @since 0.1.0
 */
export type ProvisionOptions = ProvisionOptionsBase & RegistrySource;

/**
 * Inputs for `publish`, the place-uploader half of a decomposed deploy. A pure
 * uploader: it mints nothing, runs no codegen, and builds no place, so it
 * omits every asset- and codegen-related seam of {@link DeployOptions}.
 *
 * @since 0.1.0
 */
export type PublishOptions = PublishOptionsBase & RegistrySource;

/**
 * What a successful `deploy`, `provision`, or `publish` returns: the
 * persisted `BedrockState`, plus the badge creates the free badge quota
 * left for a later Deploy. `deferredCreates` is absent when nothing was
 * deferred and is never written to State.
 *
 * @since 0.4.0
 */
export interface DeployedState extends BedrockState {
	/** Badge creates left for a later Deploy, in Key order. */
	readonly deferredCreates?: ReadonlyArray<DeferredCreate>;
	/**
	 * Why the run's hold could not be released. The reconcile succeeded, but
	 * a later run may wait for expiry or need explicit lock recovery.
	 * This metadata is never written to State.
	 *
	 * @since 0.4.0
	 */
	readonly lockReleaseError?: StateLockError;
	/**
	 * Keys of the badges created as **Paid creates**, in Key order. Absent
	 * when no create was paid for; never written to State.
	 *
	 * @since 0.5.0
	 */
	readonly paidCreates?: ReadonlyArray<ResourceKey>;
	/**
	 * Robux the Paid creates spent. Absent when no create was paid for; never
	 * written to State.
	 *
	 * @since 0.5.0
	 */
	readonly robuxSpent?: number;
}

/**
 * Failure surfaced by `deploy`. Stage-tagged so callers can branch on
 * `kind` to distinguish reconciliation failures (`stateReadFailed`,
 * `applyFailed`, `codegenFailed`, `buildFailed`, ...) from
 * default-construction failures (`configLoadFailed`, `stateNotConfigured`,
 * `unknownEnvironment`, `incompletePlaceEntry`, `incompleteUniverseEntry`,
 * `missingCredential`, `unsupportedBackend`, `registryConfigMissing`,
 * `missingBuildStep`).
 * A hold the resolved **Backend** declares is taken before anything is
 * applied; a `lockAcquireFailed` deploy applied no **Operation** at all.
 * `codegenFailed` cannot mask an `applyFailed`: a partial apply still emits
 * codegen for the keys that resolved, but the returned error stays
 * `applyFailed`, with a failed codegen carried on its `codegenFailure`.
 * A fused deploy whose provision stage fails never runs the
 * build step; a build step that throws returns `buildFailed` with the
 * checkpoint's outputs and marker still persisted, so the next green run
 * self-heals; codegen enabled with no build step available returns
 * `missingBuildStep` before anything is minted.
 * With an OAuth `credential`, a `deploy` or `publish` that would publish a
 * place returns `credentialNotSupported` with those place keys before the
 * first Open Cloud write: place publish accepts only an API key.
 *
 * @since 0.1.0
 */
export type DeployError = (
	| BadgeQuotaExceededError
	| CreateKeyRejectedError
	| IncompleteBadgeEntryError
	| IncompletePassEntryError
	// eslint-disable-next-line ts/no-deprecated -- kept in the public union until a breaking release removes it.
	| IncompletePlaceEntryError
	| IncompleteProductEntryError
	| IncompleteUniverseEntryError
	| LiveCheckError
	| MissingCredentialError
	| OutOfBandEditsError
	| PluginStateBackendError
	| RegistryConfigError
	| StateNotConfiguredError
	| UniverseOwnerMismatchError
	| UniverseProvisionFailedError
	| UnknownEnvironmentError
	| UnsupportedBackendError
	| {
			/**
			 * An **Interrupt** came before Apply: the run applied no
			 * Operation and wrote **State** only for a universe it created.
			 * Or it came during the provision stage of a fused Deploy: the
			 * provision stage wrote **State**; the build and publish did not
			 * run.
			 *
			 * @since 0.5.0
			 */
			readonly kind: "interrupted";
	  }
	| {
			/**
			 * The **Unconfirmed paid creates** whose Key the Deploy would
			 * create. Roblox may have made those badges and charged for them,
			 * so the Deploy sends no create and is refused before Apply.
			 *
			 * @since 0.5.0
			 */
			readonly creates: ReadonlyArray<UnconfirmedPaidCreate>;
			readonly kind: "unconfirmedPaidCreates";
	  }
	| {
			/**
			 * The Apply failure of the same pass, with its failed keys and
			 * causes. Absent when Apply succeeded. Its `applied` list repeats
			 * `unrecorded`.
			 *
			 * @since 0.4.0
			 */
			readonly applyFailure?: AggregateApplyError;
			readonly cause: StateError;
			readonly kind: "stateWriteFailed";
			/**
			 * Resources this pass applied upstream and the failed write never
			 * recorded, so a caller can name what is now untracked. Resources
			 * an earlier write already persisted are absent, as are noops.
			 */
			readonly unrecorded: ReadonlyArray<ResourceCurrentState>;
			readonly unsavedState: BedrockState;
	  }
	| {
			readonly cause: AggregateApplyError;
			/**
			 * The codegen failure that followed the partial Apply. Present
			 * only when codegen ran for the keys that resolved and failed;
			 * absent when codegen succeeded, was not enabled, or did not run.
			 *
			 * @since 0.4.0
			 */
			readonly codegenFailure?: CodegenError;
			readonly kind: "applyFailed";
	  }
	| { readonly cause: BuildDesiredError; readonly kind: "buildDesiredFailed" }
	| { readonly cause: CodegenError; readonly kind: "codegenFailed" }
	| { readonly cause: ConfigError; readonly kind: "configLoadFailed" }
	| { readonly cause: StateError; readonly kind: "stateReadFailed" }
	| { readonly cause: StateLockError; readonly kind: "lockAcquireFailed" }
	| { readonly kind: "buildFailed"; readonly reason: string }
	| {
			readonly kind: "credentialNotSupported";
			/** Keys of the places whose publish needs an API key. */
			readonly places: ReadonlyArray<ResourceKey>;
	  }
	| { readonly kind: "missingBuildStep" }
) & {
	/**
	 * Badge creates left for a later Deploy, absent when none were deferred
	 * before the failure.
	 *
	 * @since 0.4.0
	 */
	readonly deferredCreates?: ReadonlyArray<DeferredCreate>;
	/**
	 * Why the run's hold could not be released, alongside the primary failure.
	 * Recovery fields remain on the primary error; a later run may wait for
	 * expiry or need explicit lock recovery.
	 *
	 * @since 0.4.0
	 */
	readonly lockReleaseError?: StateLockError;
	/**
	 * Keys of the badges created as **Paid creates** before the failure, in
	 * Key order. Absent when no create was paid for.
	 *
	 * @since 0.5.0
	 */
	readonly paidCreates?: ReadonlyArray<ResourceKey>;
	/**
	 * Robux the Paid creates spent before the failure. Absent when no create
	 * was paid for.
	 *
	 * @since 0.5.0
	 */
	readonly robuxSpent?: number;
};

interface DeployOptionsBase extends LiveCheckOptions {
	/**
	 * Spend approval: let badge creates beyond the free badge quota be
	 * **Paid creates**, up to the Environment's `spendLimit`. Without it, the
	 * Deploy spends no Robux, even when the Environment sets a limit.
	 *
	 * @since 0.5.0
	 */
	readonly allowSpend?: boolean | undefined;
	/**
	 * Build step run between the provision and publish stages of a fused
	 * deploy; see {@link BuildStep}. Required when codegen is enabled and a
	 * place is declared (a codegen project owes a freshly built artifact on
	 * every deploy, so its absence is a `missingBuildStep` error); ignored
	 * when codegen is not enabled, because a no-codegen deploy publishes the
	 * pre-built file in a single pass without building anything.
	 */
	readonly build?: BuildStep;
	/**
	 * Writer for codegen output; defaults to a node-fs writer rooted at
	 * `config.codegen.output`. Supplied to fake the write step at this seam.
	 * Only consulted when codegen is enabled and `emit` is supplied.
	 */
	readonly codegenWriter?: CodegenWriterPort;
	/**
	 * Pre-loaded, optionally-mutated project config. Omit to call
	 * `loadConfig()` automatically.
	 */
	readonly config?: Config;
	/**
	 * Keys of badges the user confirms Roblox did not make. Each clears the
	 * **Unconfirmed paid create** of its Key, so the Deploy may create and
	 * pay for the badge again. A Key without one is ignored.
	 *
	 * @since 0.5.0
	 */
	readonly confirmNoBadge?: ReadonlyArray<string> | undefined;
	/**
	 * Codegen emitter. Supplied programmatically (a function cannot round-trip
	 * through a config file). When codegen is enabled in config and this is
	 * supplied, `deploy` runs it after a successful state write.
	 */
	readonly emit?: Emitter;
	/**
	 * Environment name; threaded into `StatePort.read` and the persisted
	 * snapshot.
	 */
	readonly environment: string;
	/**
	 * `fetch` override plumbed into the default-constructed gist adapter when
	 * `statePort` is omitted.
	 */
	readonly fetch?: GistFetch;
	/**
	 * Reads an environment variable; defaults to `(name) =>
	 * process.env[name]`.
	 */
	readonly getEnv?: (name: string) => string | undefined;
	/**
	 * Aborts to end the grace period of an **Interrupt** at once: requests in
	 * flight are aborted without the 5 s wait. Ignored until `signal`
	 * aborts.
	 *
	 * @since 0.5.0
	 */
	readonly interruptGraceEnd?: AbortSignal | undefined;
	/**
	 * Loader invoked when `config` is omitted. Omit it too and the project
	 * loads through `loadProjectAsync`, which also registers what the
	 * config's `plugins` entries declared; a loader supplied here returns a
	 * config alone, so name its **Backend**s through `plugins` instead.
	 */
	readonly loadConfig?: (options?: LoadConfigOptions) => Promise<Result<Config, ConfigError>>;
	/**
	 * What the loaded plugins declared, which decides the **Backend**s
	 * `config.state.backend` can name beyond the builtins. Defaults to what
	 * the config load registered; supply it alongside a pre-loaded `config`
	 * so a plugin-declared **Backend** still resolves.
	 */
	readonly plugins?: PluginRegistry;
	/**
	 * Optional sink for per-resource and aggregate progress events. When
	 * supplied, `applyOps` emits one started/terminal pair per non-noop op
	 * (plus per-noop and summary events), and `deploy` emits `stateWritten`
	 * after a successful state-write. Omit to run silently.
	 */
	readonly progress?: ProgressPort;
	/**
	 * Reads file bytes for resources that have file-backed inputs. Defaults to
	 * `node:fs/promises.readFile`.
	 */
	readonly readFile?: (path: string) => Promise<Uint8Array>;
	/**
	 * Aborts to start an **Interrupt**, at any point after the run takes the
	 * lock. No new Operation or read starts. Requests in flight get 5 s to
	 * finish, then they are aborted. The run then writes **State** with what
	 * finished and releases the lock. An Interrupt before Apply writes no State
	 * the run did not already change and returns `interrupted`. A paid badge
	 * create that was aborted becomes an **Unconfirmed paid create**. The run
	 * never adds process signal handlers; a caller wires its own.
	 *
	 * @since 0.5.0
	 */
	readonly signal?: AbortSignal | undefined;
	/**
	 * Exclusion taken on the target environment for the length of the run.
	 * Defaults to whatever the resolved **Backend** declares, which for a
	 * **Backend** that declares no locking is nothing at all: the deploy then
	 * runs without a hold, exactly as it does today. Supplying it overrides
	 * the **Backend**'s declaration.
	 */
	readonly stateLockPort?: StateLockPort;
	/**
	 * Backend used to read the prior snapshot and persist the new one.
	 * Default-constructed from `config.state` and `BEDROCK_GITHUB_TOKEN` when
	 * omitted. A supplied port also serves cross-environment reads for
	 * codegen and declaration reports; otherwise each environment uses its
	 * own configured backend.
	 */
	readonly statePort?: StatePort;
}

interface ProvisionOptionsBase extends LiveCheckOptions {
	/**
	 * Writer for codegen output; defaults to a node-fs writer rooted at
	 * `config.codegen.output`. Only consulted when codegen is enabled.
	 */
	readonly codegenWriter?: CodegenWriterPort;
	/**
	 * Pre-loaded, optionally-mutated project config. Omit to call
	 * `loadConfig()` automatically.
	 */
	readonly config?: Config;
	/**
	 * Codegen emitter. Supplied programmatically. When codegen is enabled in
	 * config, `provision` runs it after the checkpoint write.
	 */
	readonly emit?: Emitter;
	/**
	 * Environment name; threaded into `StatePort.read` and the persisted
	 * snapshot.
	 */
	readonly environment: string;
	/**
	 * `fetch` override plumbed into the default-constructed gist adapter when
	 * `statePort` is omitted.
	 */
	readonly fetch?: GistFetch;
	/**
	 * Reads an environment variable; defaults to `(name) =>
	 * process.env[name]`.
	 */
	readonly getEnv?: (name: string) => string | undefined;
	/**
	 * Aborts to end the grace period of an **Interrupt** at once: requests in
	 * flight are aborted without the 5 s wait. Ignored until `signal`
	 * aborts.
	 *
	 * @since 0.5.0
	 */
	readonly interruptGraceEnd?: AbortSignal | undefined;
	/**
	 * Loader invoked when `config` is omitted. Omit it too and the project
	 * loads through `loadProjectAsync`, which also registers what the
	 * config's `plugins` entries declared; a loader supplied here returns a
	 * config alone, so name its **Backend**s through `plugins` instead.
	 */
	readonly loadConfig?: (options?: LoadConfigOptions) => Promise<Result<Config, ConfigError>>;
	/**
	 * What the loaded plugins declared, which decides the **Backend**s
	 * `config.state.backend` can name beyond the builtins. Defaults to what
	 * the config load registered; supply it alongside a pre-loaded `config`
	 * so a plugin-declared **Backend** still resolves.
	 */
	readonly plugins?: PluginRegistry;
	/**
	 * Optional sink for per-resource and aggregate progress events. Omit to
	 * run silently.
	 */
	readonly progress?: ProgressPort;
	/**
	 * Reads file bytes for resources that have file-backed inputs. Defaults to
	 * `node:fs/promises.readFile`.
	 */
	readonly readFile?: (path: string) => Promise<Uint8Array>;
	/**
	 * Aborts to start an **Interrupt**, at any point after the run takes the
	 * lock. No new Operation or read starts. Requests in flight get 5 s to
	 * finish, then they are aborted. The run then writes **State** with what
	 * finished and releases the lock. An Interrupt before Apply writes no State
	 * the run did not already change and returns `interrupted`. A paid badge
	 * create that was aborted becomes an **Unconfirmed paid create**. The run
	 * never adds process signal handlers; a caller wires its own.
	 *
	 * @since 0.5.0
	 */
	readonly signal?: AbortSignal | undefined;
	/**
	 * Exclusion taken on the target environment for the length of the run.
	 * Defaults to whatever the resolved **Backend** declares, which for a
	 * **Backend** that declares no locking is nothing at all: the deploy then
	 * runs without a hold, exactly as it does today. Supplying it overrides
	 * the **Backend**'s declaration.
	 */
	readonly stateLockPort?: StateLockPort;
	/**
	 * Backend used to read the prior snapshot and persist the new one.
	 * Default-constructed from `config.state` and `BEDROCK_GITHUB_TOKEN` when
	 * omitted.
	 */
	readonly statePort?: StatePort;
}

interface PublishOptionsBase extends LiveCheckOptions {
	/**
	 * Pre-loaded, optionally-mutated project config. Omit to call
	 * `loadConfig()` automatically.
	 */
	readonly config?: Config;
	/**
	 * Environment name; threaded into `StatePort.read` and the persisted
	 * snapshot.
	 */
	readonly environment: string;
	/**
	 * `fetch` override plumbed into the default-constructed gist adapter when
	 * `statePort` is omitted.
	 */
	readonly fetch?: GistFetch;
	/**
	 * Reads an environment variable; defaults to `(name) =>
	 * process.env[name]`.
	 */
	readonly getEnv?: (name: string) => string | undefined;
	/**
	 * Aborts to end the grace period of an **Interrupt** at once: requests in
	 * flight are aborted without the 5 s wait. Ignored until `signal`
	 * aborts.
	 *
	 * @since 0.5.0
	 */
	readonly interruptGraceEnd?: AbortSignal | undefined;
	/**
	 * Loader invoked when `config` is omitted. Omit it too and the project
	 * loads through `loadProjectAsync`, which also registers what the
	 * config's `plugins` entries declared; a loader supplied here returns a
	 * config alone, so name its **Backend**s through `plugins` instead.
	 */
	readonly loadConfig?: (options?: LoadConfigOptions) => Promise<Result<Config, ConfigError>>;
	/**
	 * What the loaded plugins declared, which decides the **Backend**s
	 * `config.state.backend` can name beyond the builtins. Defaults to what
	 * the config load registered; supply it alongside a pre-loaded `config`
	 * so a plugin-declared **Backend** still resolves.
	 */
	readonly plugins?: PluginRegistry;
	/**
	 * Optional sink for per-resource and aggregate progress events. Omit to
	 * run silently.
	 */
	readonly progress?: ProgressPort;
	/**
	 * Reads on-disk place artifacts to publish. Defaults to
	 * `node:fs/promises.readFile`.
	 */
	readonly readFile?: (path: string) => Promise<Uint8Array>;
	/**
	 * Aborts to start an **Interrupt**, at any point after the run takes the
	 * lock. No new Operation or read starts. Requests in flight get 5 s to
	 * finish, then they are aborted. The run then writes **State** with what
	 * finished and releases the lock. An Interrupt before Apply writes no State
	 * the run did not already change and returns `interrupted`. The run never
	 * adds process signal handlers; a caller wires its own.
	 *
	 * @since 0.5.0
	 */
	readonly signal?: AbortSignal | undefined;
	/**
	 * Exclusion taken on the target environment for the length of the run.
	 * Defaults to whatever the resolved **Backend** declares, which for a
	 * **Backend** that declares no locking is nothing at all: the deploy then
	 * runs without a hold, exactly as it does today. Supplying it overrides
	 * the **Backend**'s declaration.
	 */
	readonly stateLockPort?: StateLockPort;
	/**
	 * Backend used to read the prior snapshot and persist the new one.
	 * Default-constructed from `config.state` and `BEDROCK_GITHUB_TOKEN` when
	 * omitted.
	 */
	readonly statePort?: StatePort;
}

/** Resolved codegen dependencies; present only when codegen is active. */
interface CodegenBundle {
	readonly emit: Emitter;
	readonly writer: CodegenWriterPort;
}

interface RunDependenciesBase extends LiveCheckOptions {
	/** The run gives spend approval for **Paid creates**. */
	readonly allowSpend?: boolean | undefined;
	readonly authoredConfig: Config;
	readonly build: BuildStep | undefined;
	readonly codegen: CodegenBundle | undefined;
	readonly config: ResolvedConfig;
	/** Keys whose **Unconfirmed paid create** the user clears. */
	readonly confirmNoBadge?: ReadonlyArray<string> | undefined;
	/** The run's **Interrupt** watch, from the moment it holds the lock. */
	readonly interrupt?: RunInterrupt | undefined;
	/** Aborts to end the grace period of the **Interrupt** at once. */
	readonly interruptGraceEnd?: AbortSignal | undefined;
	readonly lockingDisabled: boolean;
	/** The run uses an OAuth Credential, so it cannot publish a place. */
	readonly oauth: boolean;
	readonly readEnvironmentState: StatePort["read"];
	readonly readFile: (path: string) => Promise<Uint8Array>;
	readonly realDisplay: Readonly<Record<string, ResourceRealDisplay>>;
	readonly settleUnchangedPlaces?: boolean;
	/** Aborts to start an **Interrupt** of the run. */
	readonly signal?: AbortSignal | undefined;
	readonly stateLockPort: StateLockPort | undefined;
	readonly statePort: StatePort;
}

interface ResolvedDependenciesBase extends RunDependenciesBase {
	/** Count badge creates Roblox refuses for cost as Deferred creates. */
	readonly allowDeferredCreates?: boolean | undefined;
	/** Keys of the badge creates the **Capacity check** deferred. */
	readonly deferredBadges?: ReadonlySet<ResourceKey>;
	readonly liveCheck: LiveCheck;
	readonly liveResources?: () => ReadonlyArray<ResourceCurrentState> | undefined;
	/**
	 * Reads the **Unconfirmed paid creates** this run's paid sends recorded.
	 */
	readonly recordedUnconfirmed?: () => ReadonlyArray<UnconfirmedPaidCreate>;
	readonly registry: DriverRegistry;
}

interface ResolvedDependencies extends ResolvedDependenciesBase {
	readonly progress: ProgressPort;
}

interface DeferringDependencies extends ResolvedDependencies {
	readonly deferredBadges: ReadonlySet<ResourceKey>;
}

/**
 * Driven dependencies picked from environment and config once the effective
 * config resolves.
 */
interface DrivenDependencies extends LiveCheckOptions {
	readonly allowSpend: boolean | undefined;
	readonly codegen: CodegenBundle | undefined;
	readonly confirmNoBadge: ReadonlyArray<string> | undefined;
	readonly interruptGraceEnd: AbortSignal | undefined;
	readonly lockingDisabled: boolean;
	readonly registry: Result<DriverRegistry, MissingCredentialError | RegistryConfigError>;
	/** Builds the Drivers again for a config that names a new universe ID. */
	readonly registryFor: (
		config: ResolvedConfig,
	) => Result<DriverRegistry, MissingCredentialError | RegistryConfigError>;
	readonly signal: AbortSignal | undefined;
	readonly stateLockPort: StateLockPort | undefined;
	readonly statePort: StatePort;
	/**
	 * Builds the universe Driver that creates a universe the config names no
	 * ID for.
	 */
	readonly universeDriver: () => Result<ResourceDriver<"universe">, MissingCredentialError>;
}

interface PendingDependenciesBase extends RunDependenciesBase {
	readonly registry: Result<DriverRegistry, MissingCredentialError | RegistryConfigError>;
	readonly registryFor: DrivenDependencies["registryFor"];
	readonly universeDriver: DrivenDependencies["universeDriver"];
}

type PendingDependencies = PendingDependenciesBase & { readonly progress: ProgressPort };

interface DrivenInputs {
	readonly config: ResolvedConfig;
	readonly options: DeployOptions;
	readonly plugins: PluginRegistry;
	readonly readFile: (path: string) => Promise<Uint8Array>;
}

interface EmitTerminalEventInputs {
	readonly environment: string;
	readonly progress: ProgressPort;
	readonly result: Result<BedrockState, DeployError>;
}

/**
 * A reconcile pipeline over resolved deps for one environment. `deploy`,
 * `provision`, and `publish` each supply one, sharing the dep-resolution and
 * progress-emission scaffolding around it.
 */
type ReconcileRunner = (
	environment: string,
	deps: ResolvedDependencies,
) => Promise<ReconcileOutcome>;

/** One reconcile plus the hold it runs under. */
interface HeldRunContext {
	readonly deps: PendingDependencies;
	readonly environment: string;
	readonly runner: ReconcileRunner;
}

interface RunContext {
	readonly options: DeployOptions;
	readonly progress: ProgressPort;
	readonly runner: ReconcileRunner;
}

interface SettledPassInputs {
	readonly deps: ResolvedDependencies;
	readonly environment: string;
	readonly keepUnchangedOwed?: boolean;
	readonly ops: ReadonlyArray<Operation>;
	readonly owedRebuild: ReadonlySet<ResourceKey>;
	readonly priorResources: ReadonlyArray<ResourceCurrentState>;
	readonly realDisplay: Readonly<Record<string, ResourceRealDisplay>>;
	readonly storedHash: Sha256Hex | undefined;
	readonly unconfirmed: ReadonlyArray<UnconfirmedPaidCreate>;
	readonly version: StateVersion | undefined;
}

interface SettleOwedInputs {
	readonly ops: ReadonlyArray<Operation>;
	readonly owed: ReadonlySet<ResourceKey>;
	readonly survivors: ReadonlyArray<ResourceCurrentState>;
}

/**
 * Outcome of the provision stage (asset stage + codegen + checkpoint).
 * `outcome` is the caller-facing result: non-success aborts any following
 * build or publish stage.
 */
interface ProvisionStage {
	readonly assetPass: ReconcilePass;
	readonly codegen: Result<Sha256Hex, CodegenError> | undefined;
	readonly outcome: Result<BedrockState, DeployError>;
}

interface AssetStageInputs {
	readonly deps: ResolvedDependencies;
	readonly environment: string;
	readonly markPlaces: ReadonlyArray<ResourceKey>;
	readonly ops: ReadonlyArray<Operation>;
	readonly priorResources: ReadonlyArray<ResourceCurrentState>;
	readonly realDisplay: Readonly<Record<string, ResourceRealDisplay>>;
	readonly storedHash: Sha256Hex | undefined;
	readonly unconfirmed: ReadonlyArray<UnconfirmedPaidCreate>;
	readonly version: StateVersion | undefined;
}

/**
 * The **Backend** ports one **Deploy** runs on, and what it says about them.
 */
interface DeployStateBackend {
	/**
	 * Whether the config turned off locking a **Backend** offers, which the
	 * deploy reports so running without a hold is never silent.
	 */
	readonly lockingDisabled: boolean;
	/** Exclusion around the deploy, absent when none is in force. */
	readonly stateLockPort: StateLockPort | undefined;
	/** Persistence for the per-environment snapshot. */
	readonly statePort: StatePort;
}

interface ReconcileInputs {
	readonly ops: ReadonlyArray<Operation>;
	readonly owedRebuild: ReadonlySet<ResourceKey>;
	readonly priorResources: ReadonlyArray<ResourceCurrentState>;
	readonly realDisplay: Readonly<Record<string, ResourceRealDisplay>>;
	readonly storedHash: Sha256Hex | undefined;
	readonly unconfirmed: ReadonlyArray<UnconfirmedPaidCreate>;
	readonly version: StateVersion | undefined;
}

/**
 * Decide whether `BEDROCK_CLI` should select the clack-backed default
 * progress adapter. Exported for direct unit coverage of the boundary
 * (`undefined` and empty string both flip to no-op; any non-empty value
 * picks clack).
 *
 * @param value - Raw `BEDROCK_CLI` value as returned by `getEnv`.
 * @returns `true` if the clack adapter should be the default.
 */
export function isCliEnvironmentFlagSet(value: string | undefined): boolean {
	return value !== undefined && value !== "";
}

/**
 * Run a full reconcile end-to-end. For a codegen project this is the fused
 * composition of {@link provision}, the {@link BuildStep}, and
 * {@link publish} in one invocation: assets are minted and codegen runs, the
 * build step produces each place's artifact once, and the publish stage
 * uploads from disk, skipping any place whose file hash already matches
 * state. Without codegen the deploy publishes the pre-built place files in a
 * single pass. Default-constructs missing deps from the project config and
 * the environment variables `BEDROCK_GITHUB_TOKEN` and `BEDROCK_API_KEY`;
 * emits a terminal `deploySuccess` or `deployFailure` event through the
 * resolved `progress` port. When `progress` is omitted, the default port
 * comes from `BEDROCK_CLI`: a non-empty value selects the clack-backed
 * adapter, any other reading selects the no-op adapter. No environment
 * lookups happen when `statePort`, `registry`, `config`, and `progress` are
 * all supplied explicitly.
 *
 * @since 0.1.0
 *
 * @param options - Target environment plus optional overrides.
 * @returns The persisted `BedrockState` on success, or a stage-tagged
 *   `DeployError` on failure.
 * @example
 *
 * ```ts
 * import { deploy } from "@bedrock-rbx/core";
 *
 * return deploy({ environment: "production" }).then((result) => {
 *     expect(result.success).toBeFalse();
 *     if (!result.success) {
 *         expect(["configLoadFailed", "stateNotConfigured"]).toContain(result.err.kind);
 *     }
 * });
 * ```
 *
 * @example
 *
 * ```ts
 * import { deploy, OpenCloudError, type BedrockState, type DriverRegistry, type StatePort } from "@bedrock-rbx/core";
 *
 * const store = new Map<string, BedrockState>();
 * const statePort: StatePort = {
 *     async read(environment) {
 *         const state = store.get(environment);
 *         return { data: state === undefined ? {} : { state }, success: true };
 *     },
 *     async write(state) {
 *         store.set(state.environment, state);
 *         return { data: undefined, success: true };
 *     },
 * };
 * const registry: DriverRegistry = {
 *     badge: { retire: async () => ({ err: new OpenCloudError("Retirement is not implemented in this example"), success: false }), create: async () => { throw new Error("unreachable: empty config"); } },
 *     developerProduct: {
 *         retire: async () => ({ err: new OpenCloudError("Retirement is not implemented in this example"), success: false }),
 *         create: async () => { throw new Error("unreachable: empty config"); },
 *     },
 *     gamePass: { retire: async () => ({ err: new OpenCloudError("Retirement is not implemented in this example"), success: false }), create: async () => { throw new Error("unreachable: empty config"); } },
 *     place: { retire: async () => ({ err: new OpenCloudError("Retirement is not implemented in this example"), success: false }), create: async () => { throw new Error("unreachable: empty config"); } },
 *     universe: { retire: async () => ({ err: new OpenCloudError("Retirement is not implemented in this example"), success: false }), create: async () => { throw new Error("unreachable: empty config"); } },
 * };
 *
 * return deploy({
 *     config: {
 *         environments: { production: {} },
 *         state: { backend: "gist", gistId: "abc" },
 *         passes: {},
 *     },
 *     environment: "production",
 *     registry,
 *     statePort,
 * }).then((result) => {
 *     expect(result.success).toBeTrue();
 *     if (result.success) {
 *         expect(result.data.environment).toBe("production");
 *         expect(result.data.resources).toBeEmpty();
 *     }
 * });
 * ```
 */
export async function deploy(options: DeployOptions): Promise<Result<DeployedState, DeployError>> {
	return executeAsync(options, runReportingReconcileAsync);
}

/**
 * Run the asset half of a deploy: apply non-place ops (minting IDs), persist
 * mutable asset fields, run codegen, and set the `pendingRebuild` marker at
 * the checkpoint. Builds and publishes no place. The minted-but-unpublished
 * state it leaves is exactly the one the marker models, so a later `publish`
 * (or the next `deploy`) republishes the affected places. Default-constructs
 * missing deps and resolves the progress port exactly as {@link deploy} does.
 *
 * @since 0.1.0
 *
 * @param options - Target environment plus optional overrides.
 * @returns The checkpoint `BedrockState` on success, or a stage-tagged
 *   `DeployError` on failure (a partial asset failure returns `applyFailed`
 *   with survivors and the marker persisted).
 * @example
 *
 * ```ts
 * import { provision } from "@bedrock-rbx/core";
 *
 * return provision({ environment: "production" }).then((result) => {
 *     expect(result.success).toBeFalse();
 *     if (!result.success) {
 *         expect(["configLoadFailed", "stateNotConfigured"]).toContain(result.err.kind);
 *     }
 * });
 * ```
 */
export async function provision(
	options: ProvisionOptions,
): Promise<Result<DeployedState, DeployError>> {
	return executeAsync(options, runProvisionAsync);
}

/**
 * Publish the on-disk artifact for every place under a `pendingRebuild`
 * marker, clearing the marker for each place actually republished. A pure
 * uploader: it mints nothing, runs no codegen, and builds no place. An
 * unchanged artifact (its file hash already matches state) is a no-op upload
 * that keeps its marker, so the place still shows as owing a rebuild until its
 * artifact changes. Default-constructs missing deps and resolves the progress
 * port exactly as {@link deploy} does.
 *
 * @since 0.1.0
 *
 * @param options - Target environment plus optional overrides.
 * @returns The persisted `BedrockState` on success, or a stage-tagged
 *   `DeployError` on failure.
 * @example
 *
 * ```ts
 * import { publish } from "@bedrock-rbx/core";
 *
 * return publish({ environment: "production" }).then((result) => {
 *     expect(result.success).toBeFalse();
 *     if (!result.success) {
 *         expect(["configLoadFailed", "stateNotConfigured"]).toContain(result.err.kind);
 *     }
 * });
 * ```
 */
export async function publish(
	options: PublishOptions,
): Promise<Result<DeployedState, DeployError>> {
	return executeAsync(options, runPublishAsync);
}

function readProcessEnvironment(name: string): string | undefined {
	return process.env[name];
}

function getEnvironmentOf(options: DeployOptions): (name: string) => string | undefined {
	return options.getEnv ?? readProcessEnvironment;
}

/**
 * Resolve the project config together with what the loaded plugins
 * declared.
 *
 * A pre-loaded `config` or an injected loader carries no registry of its
 * own, so `options.plugins` is how a programmatic caller names the
 * **Backend**s available to that config. The default path takes the
 * registry from the same load that validated the config against it.
 *
 * @param options - The caller's deploy options.
 * @returns The config and the registry its `state` block resolves against.
 */
async function pickConfigAsync(
	options: DeployOptions,
): Promise<Result<LoadedProject, DeployError>> {
	const declared = options.plugins ?? EMPTY_PLUGIN_REGISTRY;
	if (options.config !== undefined) {
		return { data: { config: options.config, plugins: declared }, success: true };
	}

	if (options.loadConfig !== undefined) {
		const injected = await options.loadConfig();
		if (!injected.success) {
			return { err: { cause: injected.err, kind: "configLoadFailed" }, success: false };
		}

		return { data: { config: injected.data, plugins: declared }, success: true };
	}

	const loaded = await loadProjectAsync();
	if (!loaded.success) {
		return { err: { cause: loaded.err, kind: "configLoadFailed" }, success: false };
	}

	return {
		data: { config: loaded.data.config, plugins: options.plugins ?? loaded.data.plugins },
		success: true,
	};
}

async function resolveEffectiveConfigAsync(options: DeployOptions): Promise<
	Result<
		{
			authoredConfig: Config;
			effective: ResolvedConfig;
			plugins: PluginRegistry;
			readFile: (path: string) => Promise<Uint8Array>;
			realDisplay: Readonly<Record<string, ResourceRealDisplay>>;
		},
		DeployError
	>
> {
	const config = await pickConfigAsync(options);
	if (!config.success) {
		return config;
	}

	const selected = resolveEnvironment(config.data.config, options.environment);
	if (!selected.success) {
		return { err: selected.err, success: false };
	}

	return {
		data: {
			authoredConfig: config.data.config,
			effective: selected.data.config,
			plugins: config.data.plugins,
			readFile: options.readFile ?? nodeReadFile,
			realDisplay: selected.data.realDisplay,
		},
		success: true,
	};
}

/**
 * Read the **Backend** the config named as the ports one deploy runs on.
 *
 * A **Backend** hands back the port it can take a hold with whatever the
 * config says; the config is what decides whether this deploy takes one. A
 * caller that supplied a lock port asked for a hold, so it takes the place
 * of the **Backend**'s own and locking is not reported as off.
 *
 * @param options - The caller's deploy options.
 * @param backend - What the configured **Backend** contributed.
 * @returns The ports the deploy runs on.
 */
function configuredBackend(options: DeployOptions, backend: StateBackend): DeployStateBackend {
	const declared = backend.locking === "exclusive" ? backend.stateLockPort : undefined;
	const stateLockPort = options.stateLockPort ?? declared;
	return {
		lockingDisabled: stateLockPort === undefined && backend.locking === "disabled",
		stateLockPort,
		statePort: backend.statePort,
	};
}

/**
 * Resolve the ports the **Backend** contributes. A supplied `statePort` is
 * the caller's whole **Backend**, so the config's `state` block is never
 * read and the hold is whatever the caller supplied alongside it; otherwise
 * both ports come from the configured **Backend**, and a supplied
 * `stateLockPort` takes the place of the one it declared.
 *
 * @param inputs - The effective config, the caller's options, and what the
 * loaded plugins declared.
 * @returns The **State port** and the **State lock port** in force, or the
 * failure that kept them from resolving.
 */
function pickStateBackend({
	config,
	options,
	plugins,
}: DrivenInputs): Result<DeployStateBackend, DeployError> {
	if (options.statePort !== undefined) {
		return {
			data: {
				lockingDisabled: false,
				stateLockPort: options.stateLockPort,
				statePort: options.statePort,
			},
			success: true,
		};
	}

	const stateConfig = resolveStateConfig(config, options.environment);
	if (!stateConfig.success) {
		return { err: stateConfig.err, success: false };
	}

	const backend = buildStateBackend({
		fetch: options.fetch,
		getEnv: getEnvironmentOf(options),
		plugins,
		stateConfig: stateConfig.data,
	});
	return backend.success
		? { data: configuredBackend(options, backend.data), success: true }
		: backend;
}

function pickRegistry(
	inputs: DrivenInputs,
): Result<DriverRegistry, MissingCredentialError | RegistryConfigError> {
	if (inputs.options.registry !== undefined) {
		return { data: inputs.options.registry, success: true };
	}

	return buildDefaultRegistry({
		config: inputs.config,
		credential: inputs.options.credential,
		getEnv: getEnvironmentOf(inputs.options),
		readFile: inputs.readFile,
	});
}

function pickUniverseDriver(
	inputs: DrivenInputs,
): Result<ResourceDriver<"universe">, MissingCredentialError> {
	if (inputs.options.registry !== undefined) {
		return { data: inputs.options.registry.universe, success: true };
	}

	return buildUniverseDriver({
		credential: inputs.options.credential,
		getEnv: getEnvironmentOf(inputs.options),
		readFile: inputs.readFile,
	});
}

function pickCodegen(options: DeployOptions, config: ResolvedConfig): CodegenBundle | undefined {
	if (!isCodegenEnabled(config.codegen)) {
		return undefined;
	}

	// No `emit` override falls back to the default Luau emitter, so an enabled
	// codegen always produces a file (zero-config); a supplied emitter may wrap
	// it. With no injected writer, output roots at `codegen.output` or, absent
	// that, the default `.bedrock/generated` directory.
	const emit =
		options.emit ??
		createDefaultEmitter({ typeDeclarations: config.codegen?.typeDeclarations });
	const writer =
		options.codegenWriter ??
		createFsCodegenWriter({ outputDir: resolveCodegenOutputDirectory(config.codegen) });

	return { emit, writer };
}

function pickDrivenDependencies(inputs: DrivenInputs): Result<DrivenDependencies, DeployError> {
	const { config, options } = inputs;
	const backend = pickStateBackend(inputs);
	if (!backend.success) {
		return backend;
	}

	const registry = pickRegistry(inputs);
	if (!registry.success && registry.err.kind !== "registryConfigMissing") {
		return registry;
	}

	const codegen = pickCodegen(options, config);

	return {
		data: {
			...backend.data,
			allowSpend: options.allowSpend,
			codegen,
			confirmNoBadge: options.confirmNoBadge,
			failOnOutOfBandEdit: options.failOnOutOfBandEdit,
			interruptGraceEnd: options.interruptGraceEnd,
			live: options.live,
			registry,
			registryFor: (provisioned) => pickRegistry({ ...inputs, config: provisioned }),
			signal: options.signal,
			universeDriver: () => pickUniverseDriver(inputs),
		},
		success: true,
	};
}

async function resolveDependenciesAsync(
	options: DeployOptions,
): Promise<Result<PendingDependenciesBase, DeployError>> {
	const base = await resolveEffectiveConfigAsync(options);
	if (!base.success) {
		return base;
	}

	const { effective, plugins, readFile, realDisplay } = base.data;
	const driven = pickDrivenDependencies({ config: effective, options, plugins, readFile });
	if (!driven.success) {
		return driven;
	}

	return {
		data: {
			...driven.data,
			authoredConfig: base.data.authoredConfig,
			build: options.build,
			config: effective,
			oauth: options.credential?.kind === "oauth",
			readEnvironmentState: createEnvironmentStateReader({
				...options,
				config: base.data.authoredConfig,
				getEnv: getEnvironmentOf(options),
				plugins,
			}),
			readFile,
			realDisplay,
		},
		success: true,
	};
}

function emitTerminalEvent({ environment, progress, result }: EmitTerminalEventInputs): void {
	if (result.success) {
		progress.emit({
			environment,
			kind: "deploySuccess",
			resourceCount: result.data.resources.length,
		});
		return;
	}

	progress.emit({ environment, error: result.err, kind: "deployFailure" });
}

async function resolveDesiredStateAsync(
	dependencies: ResolvedDependencies,
	{
		include,
		resources = flattenConfig(dependencies.config),
	}: {
		readonly include?: ((input: ResourceDesiredInput) => boolean) | undefined;
		readonly resources?: ReadonlyArray<ResourceDesiredInput>;
	} = {},
): Promise<Result<ReadonlyArray<ResourceDesiredState | RetiredInput>, DeployError>> {
	const desired = await buildDesired({
		include,
		readFile: dependencies.readFile,
		resources,
	});
	if (!desired.success) {
		return { err: { cause: desired.err, kind: "buildDesiredFailed" }, success: false };
	}

	return desired;
}

function reconcileRealDisplay({
	declared,
	desired,
	prior,
}: {
	readonly declared: Readonly<Record<string, ResourceRealDisplay>>;
	readonly desired: ReadonlyArray<ResourceDesiredState | RetiredInput>;
	readonly prior: Readonly<Record<string, ResourceRealDisplay>> | undefined;
}): Readonly<Record<string, ResourceRealDisplay>> {
	const result = { ...prior };
	for (const entry of desired) {
		if ("retired" in entry) {
			continue;
		}

		delete result[`${entry.kind}:${entry.key}`];
	}

	return { ...result, ...declared };
}

/**
 * Drop the badge creates the **Capacity check** deferred, so they send no
 * request and write no State.
 *
 * @param ops - The Diff's Operations.
 * @param deferred - Keys of the deferred badge creates, if any.
 * @returns The Operations Apply runs.
 */
function withoutDeferredBadges(
	ops: ReadonlyArray<Operation>,
	deferred: ReadonlySet<ResourceKey> | undefined,
): ReadonlyArray<Operation> {
	const dropped = new Set<Operation>(
		badgeCreatesIn(ops).filter((op) => deferred?.has(op.key) === true),
	);
	return ops.filter((op) => !dropped.has(op));
}

function prepareRevertOps(
	dependencies: ResolvedDependencies,
	baseline: {
		readonly desired: ReadonlyArray<ResourceDesiredState | RetiredInput>;
		readonly ops: ReadonlyArray<Operation>;
		readonly resources: ReadonlyArray<ResourceCurrentState>;
	},
): ReadonlyArray<Operation> {
	return withoutDeferredBadges(
		annotateReverts(baseline.ops, { ...baseline, edits: dependencies.liveCheck.edits }),
		dependencies.deferredBadges,
	);
}

function prepareInputs(
	dependencies: ResolvedDependencies,
	{
		desired,
		prior,
		stage,
	}: {
		readonly desired: ReadonlyArray<ResourceDesiredState | RetiredInput>;
		readonly prior: StateRecord;
		readonly stage: "artifacts" | "assets" | undefined;
	},
): Result<ReconcileInputs, DeployError> {
	const rebound = prepareReconcile({
		comparisonResources: dependencies.liveResources?.(),
		declarations: flattenConfig(dependencies.config),
		desired,
		includeOrphans: stage !== "artifacts",
		orphans: dependencies.config.orphans,
		prior: prior.state ?? { resources: [] },
	});
	if (!rebound.success) {
		return { err: { cause: rebound.err, kind: "buildDesiredFailed" }, success: false };
	}

	return {
		data: {
			ops: prepareRevertOps(dependencies, { ...rebound.data, desired }),
			owedRebuild: rebound.data.pendingRebuild ?? new Set<ResourceKey>(),
			priorResources: rebound.data.resources,
			realDisplay: reconcileRealDisplay({
				declared: dependencies.realDisplay,
				desired,
				prior: rebound.data.realDisplay,
			}),
			storedHash: prior.state?.codegenHash,
			unconfirmed: settledUniverseMarkers(dependencies.config, prior.state),
			version: prior.version,
		},
		success: true,
	};
}

async function loadReconcileInputsAsync({
	dependencies,
	environment,
	stage,
}: {
	readonly dependencies: ResolvedDependencies;
	readonly environment: string;
	readonly stage?: "artifacts" | "assets";
}): Promise<Result<ReconcileInputs, DeployError>> {
	const include =
		stage === undefined
			? undefined
			: (input: ResourceDesiredInput) => needsArtifact(input) === (stage === "artifacts");
	// The asset stage creates a provisioned place before the build step, from
	// its template and without its file; the publish stage publishes the file.
	const resources = flattenConfig(dependencies.config);
	const isAssetStage = stage === "assets";
	const desired = await resolveDesiredStateAsync(dependencies, {
		include,
		resources: isAssetStage ? withoutProvisionedFiles(resources) : resources,
	});
	if (!desired.success) {
		return desired;
	}

	const prior = await dependencies.statePort.read(environment);
	if (!prior.success) {
		return { err: { cause: prior.err, kind: "stateReadFailed" }, success: false };
	}

	return prepareInputs(dependencies, {
		desired: isAssetStage
			? withoutTrackedProvisions(desired.data, {
					prior: prior.data.state?.resources ?? [],
					resources,
				})
			: desired.data,
		prior: prior.data,
		stage,
	});
}

/**
 * Check the API key before the first place create, so a key that may not
 * create places fails the run before any Operation. A config whose places
 * all name a `placeId` creates none, so it skips the Diff. Publish creates
 * no place, so it sends no check. The Diff covers the deploy and provision
 * stages, since either may create a place. A Diff that cannot be planned
 * sends no check: the stage reports that failure.
 *
 * @param environment - The Environment being deployed.
 * @param deps - The resolved dependencies, including the place Driver.
 * @returns Success, or the refusal.
 */
async function checkDeployPlaceKeyAsync(
	environment: string,
	deps: ResolvedDependencies,
): Promise<Result<undefined, DeployError>> {
	const provisioned = flattenConfig(deps.config).some((input) => {
		return input.kind === "place" && !("retired" in input) && input.placeId === undefined;
	});
	if (!provisioned) {
		return { data: undefined, success: true };
	}

	// Whether a place is created depends on State, not on file contents, and
	// a place file may not be built yet: hash empty bytes instead of reading.
	const loaded = await loadReconcileInputsAsync({
		dependencies: {
			...deps,
			// eslint-disable-next-line ts/require-await -- the reader contract is async; this one returns no bytes without I/O.
			readFile: async () => new Uint8Array(),
		},
		environment,
	});
	if (!loaded.success) {
		return { data: undefined, success: true };
	}

	return checkPlaceKeyAsync({
		environment,
		ops: loaded.data.ops,
		place: deps.registry.place,
		progress: deps.progress,
	});
}

/**
 * Run the **Capacity check** before any stage writes, so a refusal leaves
 * every Kind, Open Cloud, and State untouched. A config without badges
 * creates none, so it skips the Diff the check needs.
 *
 * @param environment - The Environment being deployed.
 * @param deps - The resolved dependencies, including the badge Driver that
 *   reads the free badge quota.
 * @returns What Apply may run, or the refusal.
 */
async function checkDeployCapacityAsync(
	environment: string,
	deps: ResolvedDependencies,
): Promise<Result<CapacityPlan, DeployError>> {
	if (flattenConfig(deps.config).every((input) => input.kind !== "badge")) {
		return { data: { deferred: [], mode: "parallel" }, success: true };
	}

	const loaded = await loadReconcileInputsAsync({
		dependencies: deps,
		environment,
		stage: "assets",
	});
	if (!loaded.success) {
		return loaded;
	}

	return checkCapacityAsync({
		allowDeferredCreates: allowsDeferredCreates(deps.config.environments, environment),
		configuredSpendLimit: spendLimitOf(deps.config.environments[environment], true),
		ops: loaded.data.ops,
		quota: deps.registry.badge,
		spendLimit: spendLimitOf(deps.config.environments[environment], deps.allowSpend === true),
	});
}

function buildablePlaceKeys(config: ResolvedConfig): ReadonlyArray<ResourceKey> {
	return flattenConfig(config)
		.filter(needsArtifact)
		.map((input) => input.key);
}

function finalize(
	pass: ReconcilePass,
	codegen: Result<Sha256Hex, CodegenError> | undefined,
): Result<BedrockState, DeployError> {
	// Check write before apply: only the write carries `unsavedState`.
	if (!pass.written.success) {
		return {
			err: {
				...(pass.applied.success ? {} : { applyFailure: pass.applied.err }),
				cause: pass.written.err,
				kind: "stateWriteFailed",
				// The pass's survivors, not the whole snapshot: a resource an
				// earlier write already persisted is recorded, whatever this
				// write did.
				unrecorded: pass.applied.success ? pass.applied.data : pass.applied.err.applied,
				unsavedState: pass.merged,
			},
			success: false,
		};
	}

	// Apply outranks codegen: a partial apply still emits codegen for the keys
	// that resolved, but the deploy result stays `applyFailed`.
	if (!pass.applied.success) {
		return {
			err: {
				cause: pass.applied.err,
				...(codegen?.success === false ? { codegenFailure: codegen.err } : {}),
				kind: "applyFailed",
			},
			success: false,
		};
	}

	if (codegen !== undefined && !codegen.success) {
		return { err: { cause: codegen.err, kind: "codegenFailed" }, success: false };
	}

	return { data: pass.merged, success: true };
}

async function runCodegenStageAsync(
	dependencies: ResolvedDependencies,
	pass: ReconcilePass,
): Promise<Result<Sha256Hex, CodegenError> | undefined> {
	if (!pass.written.success || dependencies.codegen === undefined) {
		return undefined;
	}

	return runCodegenAsync({
		deployedState: pass.merged,
		emit: dependencies.codegen.emit,
		environments: Object.keys(dependencies.config.environments),
		statePort: { ...dependencies.statePort, read: dependencies.readEnvironmentState },
		writer: dependencies.codegen.writer,
	});
}

/**
 * Add the **Unconfirmed paid creates** a run recorded to those State held.
 * A pass that records one fails, so no later pass of the run adds it twice.
 *
 * @param saved - The Unconfirmed paid creates State held.
 * @param deps - The run, with the reader of what its paid sends recorded.
 * @returns Every Unconfirmed paid create.
 */
function withRecorded(
	saved: ReadonlyArray<UnconfirmedPaidCreate>,
	deps: ResolvedDependencies,
): ReadonlyArray<UnconfirmedPaidCreate> {
	return [...saved, ...(deps.recordedUnconfirmed?.() ?? [])];
}

async function runAssetStageAsync({
	deps,
	environment,
	markPlaces,
	ops,
	priorResources,
	realDisplay,
	storedHash,
	unconfirmed,
	version,
}: AssetStageInputs): Promise<ReconcilePass> {
	// The checkpoint preserves the stored hash; the fingerprint is bookkeeping
	// only and no longer gates a rebuild decision.
	return applyAndPersistAsync({
		allowDeferredCreates: deps.allowDeferredCreates,
		codegenHash: storedHash,
		environment,
		expectedVersion: version,
		interruptGraceEnd: deps.interruptGraceEnd,
		noopResources: deps.liveResources?.(),
		ops,
		pendingRebuild: new Set(markPlaces),
		priorResources,
		progress: deps.progress,
		realDisplay,
		registry: deps.registry,
		signal: deps.signal,
		statePort: deps.statePort,
		unconfirmedPaidCreates: () => withRecorded(unconfirmed, deps),
	});
}

async function runProvisionStageAsync(inputs: AssetStageInputs): Promise<ProvisionStage> {
	const assetPass = await runAssetStageAsync(inputs);
	const codegen = await runCodegenStageAsync(inputs.deps, assetPass);
	if (!assetPass.applied.success && codegen?.success === false) {
		inputs.deps.progress.emit({
			environment: inputs.environment,
			error: codegen.err,
			kind: "codegenFailed",
		});
	}

	// `finalize` returns a non-success outcome exactly when the stage must abort:
	// a partial asset failure (or failed checkpoint write) leaves survivors and
	// the marker persisted, and a codegen failure after the checkpoint retains
	// the stale hash; in every case the next run retries via the marker rather
	// than building against missing IDs. A success outcome means the checkpoint
	// is clean and a caller may proceed to a place stage.
	return { assetPass, codegen, outcome: finalize(assetPass, codegen) };
}

async function runProvisionAsync(
	environment: string,
	deps: ResolvedDependencies,
): Promise<ReconcileOutcome> {
	// Reconcile everything the build step does not produce: provision never
	// reads a place artifact, so it can run before the place is built. A
	// config-only place declares no artifact, so it reconciles here. Every
	// buildable place is marked for a later publish, its key taken from config
	// rather than a diffed op.
	const loaded = await loadReconcileInputsAsync({
		dependencies: deps,
		environment,
		stage: "assets",
	});
	if (!loaded.success) {
		return loaded;
	}

	const { ops, owedRebuild, priorResources, realDisplay, storedHash, unconfirmed, version } =
		loaded.data;
	const { assetPass, outcome } = await runProvisionStageAsync({
		deps,
		environment,
		markPlaces: [...new Set([...owedRebuild, ...buildablePlaceKeys(deps.config)])],
		ops,
		priorResources,
		realDisplay,
		storedHash,
		unconfirmed,
		version,
	});
	return withDeferred(outcome, assetPass.deferred);
}

/**
 * Refuse an OAuth run that would publish a place, before its first write.
 *
 * @param deps - The resolved run; only its credential kind is read.
 * @param places - Keys of the places the run would publish.
 * @returns A `credentialNotSupported` failure, or `undefined` to go on.
 */
function rejectOAuthPublish(
	deps: ResolvedDependencies,
	places: ReadonlyArray<ResourceKey>,
): Result<never, DeployError> | undefined {
	if (!deps.oauth || places.length === 0) {
		return undefined;
	}

	return { err: { kind: "credentialNotSupported", places }, success: false };
}

function settleOwedPlaces({ ops, owed, survivors }: SettleOwedInputs): ReadonlySet<ResourceKey> {
	// A green pass settles an owed place two ways: it republished (a place
	// survivor of this pass) or its op noop'd because the on-disk artifact
	// already matches what is live. Only a place whose dispatched op failed
	// (absent from both sets) still owes a publish and keeps its marker.
	const settled = new Set([
		...survivors.filter((resource) => resource.kind === "place").map((entry) => entry.key),
		...ops.filter((op) => op.type === "noop" && op.kind === "place").map((entry) => entry.key),
	]);
	return new Set([...owed].filter((key) => !settled.has(key)));
}

function remainingOwed(
	owedRebuild: ReadonlySet<ResourceKey>,
	survivors: ReadonlyArray<ResourceCurrentState>,
): ReadonlySet<ResourceKey> {
	// A survivor is a place that actually republished; clear its marker. A place
	// whose op noop'd (unchanged artifact) or failed is absent and keeps its
	// marker, so it still shows as owing a rebuild.
	const republished = new Set(survivors.map((resource) => resource.key));
	return new Set([...owedRebuild].filter((key) => !republished.has(key)));
}

async function runSettledPassAsync({
	deps,
	environment,
	keepUnchangedOwed,
	ops,
	owedRebuild,
	priorResources,
	realDisplay,
	storedHash,
	unconfirmed,
	version,
}: SettledPassInputs): Promise<ReconcileOutcome> {
	// This pass never owns the fingerprint: it threads the stored hash back out
	// unchanged. No-op avoidance comes from the file-hash diff (an unchanged
	// artifact op is a noop), not from the codegen fingerprint.
	const pass = await applyAndPersistAsync({
		allowDeferredCreates: deps.allowDeferredCreates,
		codegenHash: storedHash,
		environment,
		expectedVersion: version,
		interruptGraceEnd: deps.interruptGraceEnd,
		noopResources: deps.liveResources?.(),
		ops,
		pendingRebuild: (survivors) => {
			return keepUnchangedOwed === true
				? remainingOwed(owedRebuild, survivors)
				: settleOwedPlaces({ ops, owed: owedRebuild, survivors });
		},
		priorResources,
		progress: deps.progress,
		realDisplay,
		registry: deps.registry,
		signal: deps.signal,
		statePort: deps.statePort,
		unconfirmedPaidCreates: () => withRecorded(unconfirmed, deps),
	});

	return withDeferred(finalize(pass, undefined), pass.deferred);
}

async function runPublishAsync(
	environment: string,
	deps: ResolvedDependencies,
): Promise<ReconcileOutcome> {
	// Reconcile places only: publish never reads asset files. Publish just the
	// places owing a rebuild; the diff already noop's a place whose on-disk
	// artifact hash matches state, so an unchanged artifact is not dispatched (no
	// upload). The stored hash threads through unchanged: publish runs no
	// codegen.
	const loaded = await loadReconcileInputsAsync({
		dependencies: deps,
		environment,
		stage: "artifacts",
	});
	if (!loaded.success) {
		return loaded;
	}

	const { ops, owedRebuild, priorResources, realDisplay, storedHash, unconfirmed, version } =
		loaded.data;
	const placeOps = ops.filter((op) => owedRebuild.has(op.key));
	const rejected = rejectOAuthPublish(deps, placesNeedingApiKey(placeOps));
	if (rejected !== undefined) {
		return rejected;
	}

	return runSettledPassAsync({
		deps,
		environment,
		keepUnchangedOwed: deps.settleUnchangedPlaces !== true,
		ops: placeOps,
		owedRebuild,
		priorResources,
		realDisplay,
		storedHash,
		unconfirmed,
		version,
	});
}

function visibilityStage(runner: ReconcileRunner): "deploy" | "provision" | "publish" {
	switch (runner) {
		case runProvisionAsync: {
			return "provision";
		}
		case runPublishAsync: {
			return "publish";
		}
		default: {
			return "deploy";
		}
	}
}

async function runVisibleReconcileAsync({
	deps,
	environment,
	runner,
}: {
	deps: ResolvedDependencies;
	environment: string;
	runner: ReconcileRunner;
}): Promise<{
	readonly deferred: ReadonlyArray<DeferredCreate>;
	readonly result: Result<BedrockState, DeployError>;
}> {
	// Apply starts here: an Interrupt that came before it ends the run before
	// any Operation or State write of Apply.
	if (deps.interrupt?.stoppedBeforeApply() === true) {
		return { deferred: [], result: INTERRUPTED };
	}

	deps.interrupt?.beginApply();
	const { deferred = [], ...result } = await runVisibilityStageAsync({
		config: deps.config,
		environment,
		liveResources: deps.liveResources?.(),
		registry: deps.registry,
		reporting: { environment, progress: deps.progress },
		run: async (config, statePort) => {
			return runner(environment, {
				...deps,
				config,
				settleUnchangedPlaces: deps.config.universe?.visibility !== undefined,
				statePort,
			});
		},
		stage: visibilityStage(runner),
		statePort: deps.statePort,
	});
	return { deferred, result };
}

function deferredCreatesEvent(
	deferred: ReadonlyArray<DeferredCreate>,
	{
		environment,
		spendQuote,
	}: { readonly environment: string; readonly spendQuote: BadgeSpendQuote | undefined },
): BadgeCreatesDeferredEvent {
	return {
		deferred,
		environment,
		kind: "badgeCreatesDeferred",
		resetsAt: nextFreeBadgeQuotaReset(new Date()),
		...(spendQuote === undefined ? {} : { spendQuote }),
	};
}

/**
 * Report the Deferred creates of a run and attach them to its
 * result.
 *
 * @param result - What the reconcile returned.
 * @param reporting - The badge creates the run left for a later Deploy, the
 *   Environment, and the port the warning goes to.
 * @returns The result, carrying `deferredCreates` when any were deferred.
 */
function reportDeferredCreates(
	result: Result<DeployedState, DeployError>,
	{
		deferred,
		environment,
		progress,
		spendQuote,
	}: {
		readonly deferred: ReadonlyArray<DeferredCreate>;
		readonly environment: string;
		readonly progress: ProgressPort;
		readonly spendQuote: BadgeSpendQuote | undefined;
	},
): Result<DeployedState, DeployError> {
	if (deferred.length === 0) {
		return result;
	}

	progress.emit(deferredCreatesEvent(deferred, { environment, spendQuote }));
	if (result.success) {
		return { data: { ...result.data, deferredCreates: deferred }, success: true };
	}

	return { err: { ...result.err, deferredCreates: deferred }, success: false };
}

function payingBadgeDriver(
	driver: ResourceDriver<"badge">,
	{
		signal,
		spend,
	}: { readonly signal: AbortSignal | undefined; readonly spend: SpendPlan | undefined },
): PayingBadgeDriver | undefined {
	return spend === undefined ? undefined : paidBadgeCreates(driver, { ...spend, stop: signal });
}

function badgeDriverFor(
	driver: ResourceDriver<"badge">,
	{
		capacity,
		paying,
	}: { readonly capacity: CapacityPlan; readonly paying: PayingBadgeDriver | undefined },
): ResourceDriver<"badge"> {
	const paid = paying?.driver ?? driver;
	return capacity.mode === "serial" ? serialBadgeCreates(paid, capacity.order) : paid;
}

/**
 * Attach what the **Paid creates** of a run spent to its result, when any
 * create was paid for.
 *
 * @param result - What the reconcile returned.
 * @param spend - What the Paid creates spent.
 * @returns The result, carrying `paidCreates` and `robuxSpent` when any
 *   create was paid for.
 */
function withSpend(
	result: Result<DeployedState, DeployError>,
	{ paid, robux }: BadgeSpend,
): Result<DeployedState, DeployError> {
	if (paid.length === 0) {
		return result;
	}

	const spent = { paidCreates: paid, robuxSpent: robux };
	return result.success
		? { data: { ...result.data, ...spent }, success: true }
		: { err: { ...result.err, ...spent }, success: false };
}

/**
 * Run the reconcile without the badge creates the **Capacity check**
 * deferred. In an Environment that allows Deferred creates, a create Roblox
 * refuses for cost during Apply is deferred too, and with an unknown free
 * badge quota the badge creates run one at a time in Key order.
 *
 * @param context - The deferred creates, the resolved dependencies, the
 *   Environment, and the reconcile pipeline.
 * @returns What the pipeline returned, carrying every Deferred create.
 */
async function runDeferringAsync({
	capacity,
	deps,
	environment,
	runner,
}: {
	readonly capacity: CapacityPlan;
	readonly deps: DeferringDependencies;
	readonly environment: string;
	readonly runner: ReconcileRunner;
}): Promise<Result<DeployedState, DeployError>> {
	const deferred = capacity.mode === "parallel" ? capacity.deferred : [];
	const badge = withPaymentSource(deps.registry.badge, deps.config.environments[environment]);
	const paying = payingBadgeDriver(badge, { signal: deps.signal, spend: capacity.spend });
	const { deferred: refused, result } = await runVisibleReconcileAsync({
		deps: {
			...deps,
			allowDeferredCreates: allowsDeferredCreates(deps.config.environments, environment),
			deferredBadges: new Set([...deps.deferredBadges, ...deferred.map(({ key }) => key)]),
			...(paying === undefined ? {} : { recordedUnconfirmed: paying.unconfirmed }),
			registry: {
				...deps.registry,
				badge: badgeDriverFor(badge, { capacity, paying }),
			},
		},
		environment,
		runner,
	});
	const reported = reportDeferredCreates(result, {
		deferred: inKeyOrder([...deferred, ...refused]),
		environment,
		progress: deps.progress,
		spendQuote: capacity.mode === "parallel" ? capacity.spendQuote : undefined,
	});
	return paying === undefined ? reported : withSpend(reported, paying.spent());
}

async function runCheckedAsync({
	deps,
	environment,
	runner,
}: {
	readonly deps: DeferringDependencies;
	readonly environment: string;
	readonly runner: ReconcileRunner;
}): Promise<Result<DeployedState, DeployError>> {
	if (visibilityStage(runner) === "publish") {
		const { result } = await runVisibleReconcileAsync({
			deps,
			environment,
			runner,
		});
		return result;
	}

	const keyChecked = await checkDeployPlaceKeyAsync(environment, deps);
	if (!keyChecked.success) {
		return keyChecked;
	}

	const capacity = await checkDeployCapacityAsync(environment, deps);
	if (!capacity.success) {
		return capacity;
	}

	return runDeferringAsync({ capacity: capacity.data, deps, environment, runner });
}

/**
 * Refuse before any stage writes when a planned create has the name of a
 * live item no Key tracks. Only the listed Kinds are checked, so a run
 * without a live check plans no Diff for it.
 *
 * @param inputs - The Environment, the resolved dependencies, and the live
 *   lists read before Apply.
 * @returns Success, or the refusal naming each `importId` line.
 */
async function guardCreatesAsync({
	deps,
	environment,
	snapshot,
}: {
	readonly deps: ResolvedDependencies;
	readonly environment: string;
	readonly snapshot: LiveSnapshot;
}): Promise<Result<undefined, DeployError>> {
	if (NAME_GUARDED_KINDS.every((kind) => snapshot[kind] === undefined)) {
		return { data: undefined, success: true };
	}

	const loaded = await loadReconcileInputsAsync({
		dependencies: deps,
		environment,
		stage: "assets",
	});
	if (!loaded.success) {
		return loaded;
	}

	const guarded = guardCreatesByName({
		environment,
		ops: loaded.data.ops,
		prefix: environmentPrefix(deps.config, environment),
		resources: loaded.data.priorResources,
		snapshot,
	});
	return guarded.success
		? guarded
		: { err: { cause: guarded.err, kind: "buildDesiredFailed" }, success: false };
}

/**
 * Record the Environment's imports before the live check, reporting each
 * one, so every stage reads them as Current state.
 *
 * @param inputs - The run's dependencies with its Drivers.
 * @returns The State port that sees the imports and the **Unconfirmed paid
 *   creates** that stop a create, or the refusal.
 */
async function importBeforeLiveCheckAsync(
	inputs: Except<PendingDependencies, "registry"> & {
		readonly environment: string;
		readonly registry: DriverRegistry;
	},
): Promise<
	Result<
		{
			readonly statePort: StatePort;
			readonly unconfirmed: ReadonlyArray<UnconfirmedPaidCreate>;
		},
		DeployError
	>
> {
	const imports = await importIntoStatePortAsync(inputs, inputs.statePort);
	if (!imports.success) {
		return imports;
	}

	for (const { key, kind, robloxId } of imports.data.imported) {
		inputs.progress.emit({
			key,
			environment: inputs.environment,
			kind: "resourceImported",
			resourceKind: kind,
			robloxId,
		});
	}

	const { statePort, unconfirmed } = imports.data;
	return { data: { statePort, unconfirmed }, success: true };
}

/**
 * Keep the run from creating a badge an **Unconfirmed paid create** marks.
 * A publish creates no badge, so it goes on. In an Environment that allows
 * Deferred creates the marked Keys are skipped and reported; otherwise the
 * run is refused before Apply.
 *
 * @param context - The run's dependencies, Environment, and pipeline.
 * @param unconfirmed - The Unconfirmed paid creates that stop a create.
 * @returns The Keys the run skips, or the refusal.
 */
function skipUnconfirmed(
	{ deps, environment, runner }: HeldRunContext,
	unconfirmed: ReadonlyArray<UnconfirmedPaidCreate>,
): Result<ReadonlySet<ResourceKey>, DeployError> {
	if (unconfirmed.length === 0 || visibilityStage(runner) === "publish") {
		return { data: new Set(), success: true };
	}

	if (!allowsDeferredCreates(deps.config.environments, environment) || holdsPlace(unconfirmed)) {
		return { err: { creates: unconfirmed, kind: "unconfirmedPaidCreates" }, success: false };
	}

	deps.progress.emit({
		creates: unconfirmed,
		environment,
		kind: "unconfirmedPaidCreatesSkipped",
	});
	return { data: new Set(unconfirmed.map(({ key }) => key)), success: true };
}

async function runLiveAsync(
	{ deps, environment, runner }: HeldRunContext,
	registry: DriverRegistry,
): Promise<Result<DeployedState, DeployError>> {
	const imports = await importBeforeLiveCheckAsync({ ...deps, environment, registry });
	if (!imports.success) {
		return imports;
	}

	const skipped = skipUnconfirmed({ deps, environment, runner }, imports.data.unconfirmed);
	if (!skipped.success) {
		return skipped;
	}

	const { statePort } = imports.data;
	const live = await prepareLiveDeployAsync({ ...deps, environment, registry, statePort });
	if (!live.success) {
		return live;
	}

	const { check, liveSnapshot: snapshot } = live.data;
	deps.progress.emit({ check, environment, kind: "liveCheck" });
	const recovering = recoverCreates(registry, { ...deps, environment, snapshot });
	const resolved = {
		...deps,
		...live.data,
		deferredBadges: skipped.data,
		liveCheck: check,
		registry: recovering,
	};
	const guarded = await guardCreatesAsync({ deps: resolved, environment, snapshot });
	if (!guarded.success) {
		return guarded;
	}

	return runCheckedAsync({ deps: resolved, environment, runner });
}

/**
 * Check the universe owner, let the universe win on its start place, then
 * run the live Deploy with the built Drivers.
 *
 * @param context - The run's dependencies, Environment, and pipeline.
 * @param registry - The Drivers built for the run.
 * @returns The persisted State, or the first failure.
 */
async function runRegisteredAsync(
	{ deps, environment, runner }: HeldRunContext,
	registry: DriverRegistry,
): Promise<Result<DeployedState, DeployError>> {
	const owned = await checkUniverseOwnerAsync({
		config: deps.config,
		universe: registry.universe,
	});
	if (!owned.success) {
		return owned;
	}

	const yielded = await yieldStartPlaceAsync({
		config: deps.config,
		environment,
		universe: registry.universe,
	});
	if (!yielded.success) {
		return yielded;
	}

	for (const event of yielded.data.skipped) {
		deps.progress.emit(event);
	}

	return runLiveAsync(
		{ deps: { ...deps, config: yielded.data.config }, environment, runner },
		registry,
	);
}

/**
 * Give a universe entry that names no `universeId` its universe, creating
 * it when State tracks none, and build the Drivers for that universe.
 *
 * @param context - The run's dependencies and Environment.
 * @returns The dependencies for the universe, or why the run stopped.
 */
async function provisionUniverseStageAsync({
	deps,
	environment,
}: HeldRunContext): Promise<Result<PendingDependencies, DeployError>> {
	const provisioned = await provisionUniverseAsync({
		config: deps.config,
		driver: deps.universeDriver,
		environment,
		progress: deps.progress,
		signal: deps.interrupt?.requests,
		statePort: deps.statePort,
		stop: deps.signal,
	});
	if (!provisioned.success) {
		return provisioned;
	}

	const config = provisioned.data;
	return { data: { ...deps, config, registry: deps.registryFor(config) }, success: true };
}

/**
 * Drivers for a config that names no universe, read from the universe State
 * tracks. A missing registry field cannot hide a saved universe's removal:
 * an adopted universe is refused, and a provisioned one gets Drivers that
 * reach it, so its retirement can run. This path reads once under the same
 * hold as reconciliation; it never hands a cached snapshot to a later stage.
 *
 * @param deps - The run's dependencies, whose registry failed.
 * @param environment - The Environment the run deploys.
 * @returns The Drivers, or why the run stopped.
 */
async function savedUniverseRegistryAsync(
	deps: PendingDependencies,
	environment: string,
): Promise<Result<DriverRegistry, DeployError>> {
	const prior = await deps.statePort.read(environment);
	if (!prior.success) {
		return { err: { cause: prior.err, kind: "stateReadFailed" }, success: false };
	}

	const universe = prior.data.state?.resources.find(
		(resource): resource is ResourceCurrentState<"universe"> => resource.kind === "universe",
	);
	if (universe === undefined) {
		return deps.registry;
	}

	if (!isProvisionedUniverse(universe)) {
		const refused = universeKind.assertRetirable(universe.key);
		return { err: { cause: refused.err, kind: "buildDesiredFailed" }, success: false };
	}

	return deps.registryFor({
		...deps.config,
		universe: { universeId: savedUniverseId(universe) },
	});
}

async function runWithRegistryAsync(
	context: HeldRunContext,
): Promise<Result<DeployedState, DeployError>> {
	const ready = await provisionUniverseStageAsync(context);
	if (!ready.success) {
		return ready;
	}

	const { environment, runner } = context;
	const deps = ready.data;
	const registry = deps.registry.success
		? deps.registry
		: await savedUniverseRegistryAsync(deps, environment);
	return registry.success
		? runRegisteredAsync({ deps, environment, runner }, registry.data)
		: registry;
}

function withGuard<T, E>(built: Result<T, E>, guard: (data: T) => T): Result<T, E> {
	return built.success ? { data: guard(built.data), success: true } : built;
}

/**
 * Give the run's reads and checks the request signal of its **Interrupt**
 * watch, and keep them from starting once an Interrupt came before Apply.
 *
 * @param deps - The run's dependencies.
 * @param interrupt - The run's Interrupt watch, if it has a signal.
 * @returns The dependencies whose Drivers read under the watch.
 */
function guardedDependencies(
	deps: PendingDependencies,
	interrupt: RunInterrupt | undefined,
): PendingDependencies {
	return {
		...deps,
		interrupt,
		registryFor: (config) => {
			return withGuard(deps.registryFor(config), (registry) => {
				return guardRegistry(registry, interrupt);
			});
		},
		universeDriver: () => {
			return withGuard(deps.universeDriver(), (driver) => guardReads(driver, interrupt));
		},
	};
}

/**
 * Run the pipeline under its **Interrupt** watch, which starts once the run
 * holds the lock. A failure after an Interrupt that came before Apply ends
 * the run with `interrupted`, unless it names what the operator must do
 * next: a State write that failed, or an **Unconfirmed paid create**.
 *
 * @param context - The run's dependencies, Environment, and pipeline.
 * @returns What the pipeline returned, or `interrupted`.
 */
async function runWatchedAsync(
	context: HeldRunContext,
): Promise<Result<DeployedState, DeployError>> {
	const { deps } = context;
	const interrupt = watchRunInterrupt(deps.signal, deps.interruptGraceEnd);
	try {
		const result = await runWithRegistryAsync({
			...context,
			deps: guardedDependencies(deps, interrupt),
		});
		if (
			interrupt?.stoppedBeforeApply() !== true ||
			(!result.success && KEPT_ON_INTERRUPT.has(result.err.kind))
		) {
			return result;
		}

		return INTERRUPTED;
	} finally {
		interrupt?.dispose();
	}
}

/**
 * Give a hold up without letting the attempt speak for the deploy.
 *
 * A refusal is a typed `Result` the port documents; a rejection is a lock
 * store the adapter could not reach at all. Neither may reach the caller in
 * place of the deploy's own outcome, because the result being replaced is
 * the one carrying the resources that were applied but never recorded.
 *
 * @param hold - The hold to give up.
 * @returns The release failure, when the backend reported one.
 */
async function releaseHoldAsync(hold: StateLockHold): Promise<StateLockError | undefined> {
	try {
		const released = await hold.release();
		return released.success ? undefined : released.err;
	} catch (err) {
		return { detail: err, reason: safeStringify(err) };
	}
}

/**
 * Preserve the reconcile outcome while reporting a hold that could not be
 * released.
 *
 * @param context - Dependencies and reconcile pipeline run under the hold.
 * @param hold - Acquired hold released once when the pipeline settles.
 * @returns The reconcile outcome with optional release warning metadata.
 */
async function runAndReleaseAsync(
	{ deps, environment, runner }: HeldRunContext,
	hold: StateLockHold,
): Promise<Result<DeployedState, DeployError>> {
	let result: Result<DeployedState, DeployError>;
	let releaseError: StateLockError | undefined;
	try {
		result = await runWatchedAsync({ deps, environment, runner });
	} finally {
		releaseError = await releaseHoldAsync(hold);
		if (releaseError !== undefined) {
			deps.progress.emit({
				environment,
				error: releaseError,
				kind: "stateLockReleaseFailed",
			});
		}
	}

	if (releaseError === undefined) {
		return result;
	}

	return result.success
		? { data: { ...result.data, lockReleaseError: releaseError }, success: true }
		: { err: { ...result.err, lockReleaseError: releaseError }, success: false };
}

/**
 * Run one reconcile under the hold the resolved **Backend** declares.
 *
 * The hold is taken before the pipeline starts, so a **Backend** that locks
 * dispatches no **Driver** until the **Environment** is the caller's; a
 * refusal aborts with nothing applied. It is given up once the **State**
 * write has been *attempted*, success or failure alike, because a write that
 * failed after **Apply** is exactly when the operator needs to run again.
 *
 * A **Backend** that waits out contention reports each backoff through the
 * **Progress port**, so a queued deploy is visible rather than a silent hang.
 * A **Backend** that could not keep the hold's **Lease** reports that the
 * same way, so a deploy running on a hold it no longer has says so rather
 * than carrying on as though the **Environment** were still its own.
 *
 * A hold that could not be given up never changes the deploy's own result:
 * the failure carrying resources that were applied but not recorded has to
 * reach the operator intact.
 *
 * @param context - The environment, the resolved dependencies including the
 * hold to take, and the reconcile pipeline to run under it.
 * @returns What the pipeline returned, or `lockAcquireFailed`.
 */
async function runHeldAsync({
	deps,
	environment,
	runner,
}: HeldRunContext): Promise<Result<DeployedState, DeployError>> {
	if (deps.lockingDisabled) {
		deps.progress.emit({ environment, kind: "stateLockDisabled" });
	}

	if (deps.stateLockPort === undefined) {
		return runWatchedAsync({ deps, environment, runner });
	}

	const hold = await deps.stateLockPort.acquire(environment, {
		onLeaseLost: (error) => {
			deps.progress.emit({ environment, error, kind: "stateLockLeaseLost" });
		},
		onWaiting: (waiting) => {
			deps.progress.emit({ ...waiting, environment, kind: "stateLockWaiting" });
		},
		operation: "deploy",
	});
	if (!hold.success) {
		return { err: { cause: hold.err, kind: "lockAcquireFailed" }, success: false };
	}

	return runAndReleaseAsync({ deps, environment, runner }, hold.data);
}

/**
 * Run one reconcile under its hold and report the outcome through the
 * progress port, which is where both default-port paths converge.
 *
 * @param context - The environment, the resolved dependencies, and the
 * reconcile pipeline to run.
 * @returns What the pipeline returned.
 */
async function runHeldAndEmitAsync({
	deps,
	environment,
	runner,
}: HeldRunContext): Promise<Result<DeployedState, DeployError>> {
	const result = await runHeldAsync({ deps, environment, runner });
	emitTerminalEvent({ environment, progress: deps.progress, result });
	return result;
}

async function runAndEmitAsync({
	options,
	progress,
	runner,
}: RunContext): Promise<Result<DeployedState, DeployError>> {
	const resolved = await resolveDependenciesAsync(options);
	if (!resolved.success) {
		emitTerminalEvent({ environment: options.environment, progress, result: resolved });
		return resolved;
	}

	return runHeldAndEmitAsync({
		deps: { ...resolved.data, progress },
		environment: options.environment,
		runner,
	});
}

async function runWithDeferredProgressAsync(
	options: DeployOptions,
	runner: ReconcileRunner,
): Promise<Result<DeployedState, DeployError>> {
	const resolved = await resolveDependenciesAsync(options);
	const labelConfig = resolved.success ? resolved.data.config : options.config;
	const verbose = isVerboseEnvironmentValue(getEnvironmentOf(options)("BEDROCK_VERBOSE"));
	const progress = createDefaultProgressAdapter(labelConfig, verbose);

	if (!resolved.success) {
		emitTerminalEvent({ environment: options.environment, progress, result: resolved });
		return resolved;
	}

	return runHeldAndEmitAsync({
		deps: { ...resolved.data, progress },
		environment: options.environment,
		runner,
	});
}

async function executeAsync(
	options: DeployOptions,
	runner: ReconcileRunner,
): Promise<Result<DeployedState, DeployError>> {
	if (options.progress !== undefined) {
		return runAndEmitAsync({ options, progress: options.progress, runner });
	}

	// A non-empty `BEDROCK_CLI` selects the clack-backed adapter (resolved after
	// the config loads, for its state-backend label); every other reading runs
	// silently through the no-op adapter.
	if (isCliEnvironmentFlagSet(getEnvironmentOf(options)("BEDROCK_CLI"))) {
		return runWithDeferredProgressAsync(options, runner);
	}

	return runAndEmitAsync({ options, progress: createNoOpProgressAdapter(), runner });
}

async function invokeBuildStepAsync(
	build: BuildStep,
	environment: string,
): Promise<Result<undefined, DeployError>> {
	// The step owns an arbitrary build; a throw leaves the checkpoint's outputs
	// and marker in place and surfaces a stage-tagged buildFailed error so the
	// publish stage never runs and the next green deploy self-heals.
	try {
		await build({ environment });
		return { data: undefined, success: true };
	} catch (err) {
		return {
			err: {
				kind: "buildFailed",
				reason: safeStringify(err),
			},
			success: false,
		};
	}
}

async function runFusedPublishStageAsync(
	environment: string,
	deps: ResolvedDependencies,
): Promise<ReconcileOutcome> {
	// Reload the place inputs after the build step so the diff hashes the
	// artifact the build just wrote; a place whose file hash already matches
	// state noop's, so an unchanged artifact is never uploaded. Because the
	// build ran green, a noop place is settled and its marker clears too.
	const loaded = await loadReconcileInputsAsync({
		dependencies: deps,
		environment,
		stage: "artifacts",
	});
	if (!loaded.success) {
		return loaded;
	}

	const { ops, owedRebuild, priorResources, realDisplay, storedHash, unconfirmed, version } =
		loaded.data;
	return runSettledPassAsync({
		deps,
		environment,
		ops,
		owedRebuild,
		priorResources,
		realDisplay,
		storedHash,
		unconfirmed,
		version,
	});
}

async function runSinglePassReconcileAsync(
	environment: string,
	dependencies: ResolvedDependencies,
): Promise<ReconcileOutcome> {
	const loaded = await loadReconcileInputsAsync({ dependencies, environment });
	if (!loaded.success) {
		return loaded;
	}

	const { ops, owedRebuild, priorResources, realDisplay, storedHash, unconfirmed, version } =
		loaded.data;
	const rejected = rejectOAuthPublish(dependencies, placesNeedingApiKey(ops));
	if (rejected !== undefined) {
		return rejected;
	}

	return runSettledPassAsync({
		deps: dependencies,
		environment,
		ops,
		owedRebuild,
		priorResources,
		realDisplay,
		storedHash,
		unconfirmed,
		version,
	});
}

async function runReconcileAsync(
	environment: string,
	dependencies: ResolvedDependencies,
): Promise<ReconcileOutcome> {
	// Without codegen there is nothing to build: publish the pre-built place
	// files in a single pass. A leftover pending-rebuild marker settles in the
	// same pass. Published or already-current places clear it, failures keep it.
	if (dependencies.codegen === undefined) {
		return runSinglePassReconcileAsync(environment, dependencies);
	}

	// With no buildable place declared there is nothing to build or publish:
	// provision (asset ops, config-only places, and codegen) is the whole
	// deploy.
	if (buildablePlaceKeys(dependencies.config).length === 0) {
		return runProvisionAsync(environment, dependencies);
	}

	// A codegen project owes a freshly built artifact on every deploy, so the
	// fused pipeline needs a build step before anything is minted.
	if (dependencies.build === undefined) {
		return { err: { kind: "missingBuildStep" }, success: false };
	}

	const rejected = rejectOAuthPublish(dependencies, buildablePlaceKeys(dependencies.config));
	if (rejected !== undefined) {
		return rejected;
	}

	const provisioned = await runProvisionAsync(environment, dependencies);
	if (!provisioned.success) {
		return provisioned;
	}

	// An Interrupt during provision keeps the checkpoint and its pending
	// rebuild markers, and starts no build.
	if (dependencies.signal?.aborted === true) {
		return withDeferred({ err: { kind: "interrupted" }, success: false }, provisioned.deferred);
	}

	const built = await invokeBuildStepAsync(dependencies.build, environment);
	if (!built.success) {
		return withDeferred(built, provisioned.deferred);
	}

	const published = await runFusedPublishStageAsync(environment, dependencies);
	// Publish reconciles places only, so it never defers a badge create.
	return withDeferred(published, provisioned.deferred);
}

/**
 * Forward the version fence and keep only confirmed persisted observations.
 * @param port - The active environment's state backend.
 * @returns A forwarding port and the latest confirmed persisted observation.
 */
function observePersistedState(port: StatePort): {
	readonly known: () =>
		| undefined
		| { readonly environment: string; readonly state: BedrockState | undefined };
	readonly statePort: StatePort;
} {
	let known:
		| undefined
		| { readonly environment: string; readonly state: BedrockState | undefined };
	const statePort: StatePort = {
		async read(environment) {
			const result = await port.read(environment);
			known = result.success ? { environment, state: result.data.state } : undefined;
			return result;
		},
		async write(state, expectedVersion) {
			known = undefined;
			const result = await port.write(state, expectedVersion);
			if (result.success) {
				known = { environment: state.environment, state };
			}

			return result;
		},
	};
	return { known: () => known, statePort };
}

async function runReportingReconcileAsync(
	environment: string,
	dependencies: ResolvedDependencies,
): Promise<ReconcileOutcome> {
	const observed = observePersistedState(dependencies.statePort);
	const result = await runReconcileAsync(environment, {
		...dependencies,
		statePort: observed.statePort,
	});
	const reports = await reportDeclarationsAsync({
		config: dependencies.authoredConfig,
		known: observed.known(),
		read: dependencies.readEnvironmentState,
	});
	for (const report of reports) {
		dependencies.progress.emit({ environment, kind: "declarationReport", report });
	}

	return result;
}
