/* eslint-disable max-lines -- the public barrel lists every export. */
export { type BadgeDriverDeps, createBadgeDriver } from "./adapters/badge-driver.ts";
export {
	createClackProgressAdapter,
	type ClackProgressAdapterDeps,
} from "./adapters/clack-progress-adapter.ts";
export {
	createDeveloperProductDriver,
	type DeveloperProductDriverDeps,
} from "./adapters/developer-product-driver.ts";
export { createFsCodegenWriter, type FsCodegenWriterDeps } from "./adapters/fs-codegen-writer.ts";
export { createGamePassDriver, type GamePassDriverDeps } from "./adapters/game-pass-driver.ts";
export {
	createGistStateAdapter,
	type GistFetch,
	type GistStateAdapterDeps,
} from "./adapters/gist-state-adapter.ts";
export { createNoOpProgressAdapter } from "./adapters/no-op-progress-adapter.ts";
export { createPlaceDriver, type PlaceDriverDeps } from "./adapters/place-driver.ts";
export { createUniverseDriver, type UniverseDriverDeps } from "./adapters/universe-driver.ts";
export { createClackPort } from "./cli/clack-port.ts";
export { createDefaultSpawner } from "./cli/default-spawner.ts";
export {
	dispatchOverride,
	type OverrideInvocation,
	type SpawnOverrideError,
} from "./cli/dispatch-override.ts";
export type { ClackPort, RenderPort } from "./cli/render.ts";
export type {
	Spawner,
	SpawnInvocation,
	SpawnLaunchCause,
	SpawnLaunchError,
	SpawnSignal,
	SpawnSignalSource,
} from "./cli/spawner.ts";
export { BadgePaymentStoppedError } from "./core/badge-payment-stop.ts";
export type {
	BadgeQuotaExceededError,
	BadgeSpendQuote,
	BadgeSpendShortfall,
	DeferredCreate,
} from "./core/capacity-check.ts";
export {
	codegenView,
	codegenViewOf,
	isRedacted,
	pushedValue,
	realValue,
	type CodegenView,
	type Field,
} from "./core/codegen-view.ts";
export type { CodegenFile, EmitInput, Emitter } from "./core/codegen.ts";
export type {
	AddEntryEdit,
	AddFieldsEdit,
	ConfigEdit,
	DeclareImportEdit,
	DeclarePlaceIdEdit,
	EditCollection,
	EditFields,
	EditValue,
	UntrackEdit,
} from "./core/config-editor/edit-config.ts";
export type {
	ConfigError,
	ConfigValidationIssue,
	PluginLoadFailureReason,
} from "./core/config-error.ts";
export type { DeclarationReport } from "./core/declaration-report.ts";
export {
	createDefaultEmitter,
	DEFAULT_CODEGEN_OUTPUT_DIR,
	type DefaultEmitterOptions,
} from "./core/default-emitter.ts";
export { derivePriceFields, type PriceFields } from "./core/derive-price-fields.ts";
export { diff } from "./core/diff.ts";
export { DEFAULT_PREFIX_FORMAT, renderDisplayNamePrefix } from "./core/display-name-prefix.ts";
export { validateEnvironmentName } from "./core/environment.ts";
export { findResource } from "./core/find-resource.ts";
export {
	flattenConfig,
	type BadgeDesiredInput,
	type DeveloperProductDesiredInput,
	type GamePassDesiredInput,
	type PlaceDesiredInput,
	type ResourceDesiredInput,
	type RetiredInput,
	type UniverseDesiredInput,
} from "./core/flatten.ts";
export { GamePassOnSaleLimitError } from "./core/game-pass-on-sale-limit.ts";
export { getEnvironment, type GetEnvironmentError } from "./core/get-environment.ts";
export { shouldReuploadIcon } from "./core/icons.ts";
export type { ImportKind } from "./core/import-current.ts";
export type {
	ImportFieldDifference,
	ImportLink,
	ImportLinkCandidate,
} from "./core/import-plan-types.ts";
export type {
	AdoptField,
	AdoptFieldStatus,
	AdoptIcon,
	AdoptItem,
	AdoptKind,
	AdoptSelection,
	ImportIcon,
	ImportItem,
	ImportItemIcon,
	ImportPlan,
	ImportPlanInput,
	ImportRefusal,
	ImportRefusalReason,
	ImportSelection,
	ImportTarget,
} from "./core/import-plan-types.ts";
export { planImport } from "./core/import-plan.ts";
export { defaultKindRegistry } from "./core/kinds/index.ts";
export type {
	BuildDesiredError,
	KindIo,
	KindRegistry,
	ResourceKindModule,
} from "./core/kinds/module.ts";
export {
	compareLiveState,
	type LiveSnapshot,
	type MissingLiveResource,
	type OutOfBandEdit,
	type ResourceLiveState,
} from "./core/live-state.ts";
export type {
	MigrateError,
	MigrationReport,
	MigrationSummary,
	MigrationWarning,
	StatesByEnvironment,
} from "./core/migrate/migration-report.ts";
export { none, type None } from "./core/none.ts";
export type {
	BaseOperation,
	CreateOperation,
	NoopOperation,
	Operation,
	UntrackOperation,
	RetireOperation,
	UpdateOperation,
} from "./core/operations.ts";
export type { PluginRegistry, RegisteredStateBackend } from "./core/plugin-registry.ts";
export type {
	BedrockPlugin,
	PluginEntry,
	StateBackendBuildError,
	StateBackendContext,
	StateBackendDeclaration,
	StateBackendFetch,
	StateBackendMigrateSource,
	StateBackendPromptField,
	StateBackendSchema,
	StateBackendSourceContext,
} from "./core/plugin.ts";
export { refreshLiveState } from "./core/refresh-live-state.ts";
export { resolveStateConfig, type StateNotConfiguredError } from "./core/resolve-state-config.ts";
export {
	SOCIAL_LINK_FIELDS,
	UNIVERSE_SINGLETON_KEY,
	type BadgeDesiredState,
	type BadgeOutputs,
	type DeveloperProductDesiredState,
	type DeveloperProductOutputs,
	type GamePassDesiredState,
	type GamePassOutputs,
	type PlaceDesiredState,
	type PlaceOutputs,
	type ResourceCurrentState,
	type ResourceDesiredState,
	type ResourceKind,
	type ResourceOutputs,
	type ResourceOutputsByKind,
	type ResourceRealDisplay,
	type SocialLinkField,
	type UniverseDesiredState,
	type UniverseOutputs,
} from "./core/resources.ts";
export {
	createConfigValidator,
	isGistStateConfig,
	validateConfig,
	type BadgeEntry,
	type CodegenConfig,
	type Config,
	type ConfigEnvironmentUniverseId,
	type ConfigValidator,
	type ConfigRootUniverseId,
	type DeveloperProductEntry,
	type DisplayNamePrefixConfig,
	type EnvironmentEntry,
	type GamePassEntry,
	type GistStateConfig,
	type PlaceEntry,
	type PluginStateConfig,
	type RedactedDeveloperProductOverride,
	type RedactedEnvironmentOverride,
	type RedactedBadgeOverride,
	type RedactedGamePassOverride,
	type RedactedPlaceOverride,
	type RetiredEntry,
	type ResolvedConfig,
	type ResolvedDeveloperProductEntry,
	type ResolvedGamePassEntry,
	type ResolvedPlaceEntry,
	type ResolvedUniverseEntry,
	type ResourceEntryByKind,
	type StateConfig,
	type UniverseEntry,
	type UniverseOverlayWithId,
	type UniverseOverlayWithoutId,
} from "./core/schema.ts";
export {
	selectEnvironment,
	// eslint-disable-next-line ts/no-deprecated -- still exported until a breaking release removes it.
	type IncompletePlaceEntryError,
	// eslint-disable-next-line ts/no-deprecated -- still exported until a breaking release removes it.
	type IncompleteUniverseEntryError,
	type SelectEnvironmentError,
	type UnknownEnvironmentError,
} from "./core/select-environment.ts";
export type { StartPlaceField } from "./core/start-place-yield.ts";
export { parseStateContents, parseStateFile, serializeStateFile } from "./core/state-file.ts";
export { stateLockingCapabilityOf, type StateLockingCapability } from "./core/state-locking.ts";
export type { StateMoveBlocker, StateMoveDecision } from "./core/state-move.ts";
export type {
	BedrockState,
	StateError,
	StateErrorBase,
	StateRecord,
	StateVersion,
	UnconfirmedPaidCreate,
} from "./core/state.ts";
export { UnconfirmedPaidCreateError } from "./core/unconfirmed-paid-create.ts";
export type { CodegenWriteError, CodegenWriterPort } from "./ports/codegen-writer.ts";
export type {
	ApplySummaryEvent,
	BadgeCreatesDeferredEvent,
	CreateKeyCheckInconclusiveEvent,
	CreateRecoveredEvent,
	CreateRecoveryUnavailableEvent,
	CodegenFailedEvent,
	DeclarationReportEvent,
	DeployFailureEvent,
	DeploySuccessEvent,
	IconPendingModerationEvent,
	ProgressEvent,
	ProgressPort,
	ResourceImportedEvent,
	StartPlaceFieldSkippedEvent,
	UnconfirmedPaidCreatesSkippedEvent,
	ResourceOpFailedEvent,
	ResourceOpNoopEvent,
	ResourceOpStartedEvent,
	ResourceOpSucceededCreateEvent,
	ResourceOpSucceededEvent,
	ResourceOpSucceededUpdateEvent,
	ResourceOpSucceededUntrackEvent,
	ResourceOpSucceededRetireEvent,
	StateLockDisabledEvent,
	StateLockLeaseLostEvent,
	StateLockReleaseFailedEvent,
	StateLockWaitingEvent,
	StateWrittenEvent,
} from "./ports/progress-port.ts";
export type {
	DriverRegistry,
	ProvisionedUniverse,
	ResourceApplyContext,
	ResourceDriver,
	UniverseCreateInput,
} from "./ports/resource-driver.ts";
export type {
	StateLockAcquireOptions,
	StateLockError,
	StateLockHold,
	StateLockHolding,
	StateLockPort,
	StateLockWaiting,
} from "./ports/state-lock-port.ts";
export type { StatePort } from "./ports/state-port.ts";
export { applyOps } from "./shell/apply-ops.ts";
export type { AggregateApplyError, ApplyError, ApplyOpsReporting } from "./shell/apply-ops.ts";
export { buildDefaultRegistry, type RegistryConfigError } from "./shell/build-default-registry.ts";
export { buildDesired } from "./shell/build-desired.ts";
export {
	buildStateBackend,
	buildStatePort,
	type MissingCredentialError,
	type PluginStateBackendError,
	type StateBackend,
	type StateBackendExclusion,
	type UnsupportedBackendError,
} from "./shell/build-state-port.ts";
export type { CreateKeyRejectedError } from "./shell/check-create-key.ts";
export type { UniverseOwnerMismatchError } from "./shell/check-universe-owner.ts";
export {
	defineConfig,
	type AuthoredConfig,
	type AuthoredStateConfig,
	type ConfigContext,
	type ConfigInput,
} from "./shell/define-config.ts";
export {
	deploy,
	type BuildStep,
	type DeployedState,
	type DeployError,
	type DeployOptions,
	provision,
	type ProvisionOptions,
	type RegistrySource,
	publish,
	type PublishOptions,
} from "./shell/deploy.ts";
export {
	forceReleaseStateLockAsync,
	type ForceReleaseStateLockError,
	type ForceReleaseStateLockOptions,
	type ForceReleaseStateLockOutcome,
} from "./shell/force-release-state-lock.ts";
export {
	loadConfig,
	loadProjectAsync,
	type LoadConfigOptions,
	type LoadedProject,
} from "./shell/load-config.ts";
export { migrateMantleState, type MigrateMantleStateDeps } from "./shell/migrate-mantle-state.ts";
export {
	type MoveStateDeps,
	type MoveStateError,
	type MoveStateInputs,
	moveStateAsync,
	type StateBackendUnavailable,
	type StateMoveOutcome,
} from "./shell/move-state.ts";
export type { UniverseProvisionFailedError } from "./shell/provision-universe.ts";
export type { LiveCheckOptions, OutOfBandEditsError } from "./shell/read-live-state.ts";
export type { CodegenError } from "./shell/run-codegen.ts";
export {
	asResourceKey,
	asRobloxAssetId,
	asSha256Hex,
	isResourceKey,
	isRobloxAssetId,
	isSha256Hex,
} from "./types/ids.ts";
export type { ResourceKey, RobloxAssetId, Sha256Hex } from "./types/ids.ts";
export { OpenCloudError, type Result } from "@bedrock-rbx/ocale";
export type { SocialLink } from "@bedrock-rbx/ocale/universes";
