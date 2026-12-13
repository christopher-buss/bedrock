import type {
	ApiError,
	BadgeCostMismatchError,
	Credential,
	OpenCloudError,
	Result,
} from "@bedrock-rbx/ocale";

import { describe, expectTypeOf, it } from "vitest";

import type { RetiredInput } from "./core/flatten.ts";
import type { ResourceEntry } from "./core/schema.ts";
import {
	applyOps,
	asResourceKey,
	asRobloxAssetId,
	asSha256Hex,
	BadgePaymentStoppedError,
	buildDesired,
	createPlaceDriver,
	defineConfig,
	deploy,
	GamePassOnSaleLimitError,
	getEnvironment,
	isResourceKey,
	isRobloxAssetId,
	isSha256Hex,
	loadConfig,
	provision,
	publish,
	UnconfirmedPaidCreateError,
} from "./index.ts";
import type {
	AggregateApplyError,
	ApplyError,
	BedrockState,
	BuildDesiredError,
	Config,
	ConfigContext,
	ConfigError,
	ConfigInput,
	DeferredCreate,
	DeployedState,
	DeployError,
	DeployOptions,
	DriverRegistry,
	GetEnvironmentError,
	LoadConfigOptions,
	PlaceDesiredState,
	PlaceDriverDeps as PlaceDriverDependencies,
	PlaceEntry,
	PlaceOutputs,
	ProvisionOptions,
	PublishOptions,
	ResolvedConfig,
	ResolvedPlaceEntry,
	ResourceCurrentState,
	ResourceDesiredState,
	ResourceKey,
	RobloxAssetId,
	Sha256Hex,
} from "./index.ts";

function syncConfigBuilder(_ctx: ConfigContext) {
	return { environments: { production: {} }, passes: {} };
}

async function asyncConfigBuilder(_ctx: ConfigContext) {
	return { environments: { production: {} }, passes: {} };
}

const brandShapeCases: ReadonlyArray<readonly [name: string, assertShape: () => void]> = [
	[
		"ResourceKey",
		() => {
			expectTypeOf<ResourceKey>().toExtend<string>();
			expectTypeOf<string>().not.toExtend<ResourceKey>();
		},
	],
	[
		"RobloxAssetId",
		() => {
			expectTypeOf<RobloxAssetId>().toExtend<string>();
			expectTypeOf<string>().not.toExtend<RobloxAssetId>();
		},
	],
	[
		"Sha256Hex",
		() => {
			expectTypeOf<Sha256Hex>().toExtend<string>();
			expectTypeOf<string>().not.toExtend<Sha256Hex>();
		},
	],
];

describe("branded id types", () => {
	it.for(brandShapeCases)(
		"should declare %s as a distinct brand over string",
		([, assertShape]) => {
			assertShape();
		},
	);

	it("should treat each brand as mutually non-assignable", () => {
		expectTypeOf<ResourceKey>().not.toExtend<RobloxAssetId>();
		expectTypeOf<ResourceKey>().not.toExtend<Sha256Hex>();
		expectTypeOf<RobloxAssetId>().not.toExtend<ResourceKey>();
		expectTypeOf<RobloxAssetId>().not.toExtend<Sha256Hex>();
		expectTypeOf<Sha256Hex>().not.toExtend<ResourceKey>();
		expectTypeOf<Sha256Hex>().not.toExtend<RobloxAssetId>();
	});
});

describe(UnconfirmedPaidCreateError, () => {
	it("should be an ApiError carrying the cost the paid create offered", () => {
		expectTypeOf<UnconfirmedPaidCreateError>().toExtend<ApiError>();
		expectTypeOf<UnconfirmedPaidCreateError["expectedCost"]>().toEqualTypeOf<number>();
		expectTypeOf(UnconfirmedPaidCreateError).constructorParameters.toEqualTypeOf<
			[ApiError, number]
		>();
	});
});

describe(BadgePaymentStoppedError, () => {
	it("should be a cost refusal carrying the payment error that stopped spending", () => {
		expectTypeOf<BadgePaymentStoppedError>().toExtend<BadgeCostMismatchError>();
		expectTypeOf<BadgePaymentStoppedError["stoppedBy"]>().toEqualTypeOf<OpenCloudError>();
		expectTypeOf(BadgePaymentStoppedError).constructorParameters.toEqualTypeOf<
			[BadgeCostMismatchError, OpenCloudError]
		>();
	});
});

describe(GamePassOnSaleLimitError, () => {
	it("should be an ApiError constructed from the original rejection", () => {
		expectTypeOf<GamePassOnSaleLimitError>().toExtend<ApiError>();
		expectTypeOf(GamePassOnSaleLimitError).constructorParameters.toEqualTypeOf<[ApiError]>();
	});
});

describe(isResourceKey, () => {
	it("should carry a type predicate narrowing to ResourceKey", () => {
		expectTypeOf(isResourceKey).toEqualTypeOf<(raw: string) => raw is ResourceKey>();
	});
});

describe(isRobloxAssetId, () => {
	it("should carry a type predicate narrowing to RobloxAssetId", () => {
		expectTypeOf(isRobloxAssetId).toEqualTypeOf<(raw: string) => raw is RobloxAssetId>();
	});
});

describe(isSha256Hex, () => {
	it("should carry a type predicate narrowing to Sha256Hex", () => {
		expectTypeOf(isSha256Hex).toEqualTypeOf<(raw: string) => raw is Sha256Hex>();
	});
});

describe(asResourceKey, () => {
	it("should return a ResourceKey", () => {
		expectTypeOf(asResourceKey).toEqualTypeOf<(raw: string) => ResourceKey>();
	});
});

describe(asRobloxAssetId, () => {
	it("should return a RobloxAssetId", () => {
		expectTypeOf(asRobloxAssetId).toEqualTypeOf<(raw: string) => RobloxAssetId>();
	});
});

describe(asSha256Hex, () => {
	it("should return a Sha256Hex", () => {
		expectTypeOf(asSha256Hex).toEqualTypeOf<(raw: string) => Sha256Hex>();
	});
});

type ExpectedBuildDesiredKind =
	| "fileReadFailed"
	| "importRejected"
	| "orphanRejected"
	| "redactedNameCollision"
	| "renameRejected"
	| "retirementRejected"
	| "untrackedNameMatch";

describe(buildDesired, () => {
	it("should resolve to a Result of readonly desired state or BuildDesiredError", () => {
		expectTypeOf<Awaited<ReturnType<typeof buildDesired>>>().toEqualTypeOf<
			Result<ReadonlyArray<ResourceDesiredState | RetiredInput>, BuildDesiredError>
		>();
		expectTypeOf<BuildDesiredError["kind"]>().toEqualTypeOf<ExpectedBuildDesiredKind>();
	});
});

type ExpectedApplyErrorKind =
	| "driverFailure"
	| "interrupted"
	| "moderatedName"
	| "unexpectedThrow"
	| "updateUnsupported";

describe(applyOps, () => {
	it("should resolve to a Result of readonly current state or AggregateApplyError", () => {
		expectTypeOf<Awaited<ReturnType<typeof applyOps>>>().toEqualTypeOf<
			Result<ReadonlyArray<ResourceCurrentState>, AggregateApplyError>
		>();
		expectTypeOf<ApplyError["kind"]>().toEqualTypeOf<ExpectedApplyErrorKind>();
	});
});

type ExpectedDeployErrorKind =
	| "applyFailed"
	| "badgeQuotaExceeded"
	| "buildDesiredFailed"
	| "buildFailed"
	| "codegenFailed"
	| "configLoadFailed"
	| "createKeyRejected"
	| "credentialNotSupported"
	| "incompleteBadgeEntry"
	| "incompletePassEntry"
	| "incompletePlaceEntry"
	| "incompleteProductEntry"
	| "incompleteUniverseEntry"
	| "interrupted"
	| "liveCheckFailed"
	| "lockAcquireFailed"
	| "missingBuildStep"
	| "missingCredential"
	| "outOfBandEdits"
	| "pluginStateBackend"
	| "registryConfigMissing"
	| "stateNotConfigured"
	| "stateReadFailed"
	| "stateWriteFailed"
	| "unconfirmedPaidCreates"
	| "universeOwnerMismatch"
	| "universeProvisionFailed"
	| "unknownEnvironment"
	| "unsupportedBackend";

const RESOLVES_RESULT = "should resolve to a Result of BedrockState or DeployError";

describe(deploy, () => {
	it("should accept a single DeployOptions argument", () => {
		expectTypeOf(deploy).parameter(0).toEqualTypeOf<DeployOptions>();
	});

	it("should reject credential together with registry", () => {
		expectTypeOf<{
			credential: Credential;
			environment: string;
			registry: DriverRegistry;
		}>().not.toExtend<DeployOptions>();
		expectTypeOf<{
			credential: Credential;
			environment: string;
		}>().toExtend<DeployOptions>();
	});

	it(RESOLVES_RESULT, () => {
		expectTypeOf<Awaited<ReturnType<typeof deploy>>>().toEqualTypeOf<
			Result<DeployedState, DeployError>
		>();
	});

	it("should carry the deferred badge creates beside the persisted state", () => {
		expectTypeOf<DeployedState>().toExtend<BedrockState>();
		expectTypeOf<DeployedState["deferredCreates"]>().toEqualTypeOf<
			ReadonlyArray<DeferredCreate> | undefined
		>();
		expectTypeOf<DeferredCreate>().toEqualTypeOf<{
			readonly key: ResourceKey;
			readonly kind: "badge";
		}>();
	});

	it("should discriminate DeployError across the reconcile-stage and default-construction failure variants", () => {
		expectTypeOf<DeployError["kind"]>().toEqualTypeOf<ExpectedDeployErrorKind>();
	});

	it("should attach unsavedState only to the stateWriteFailed variant", () => {
		expectTypeOf<
			Extract<DeployError, { kind: "stateWriteFailed" }>["unsavedState"]
		>().toEqualTypeOf<BedrockState>();
	});

	it("should attach the applied-but-unrecorded resources to the stateWriteFailed variant", () => {
		expectTypeOf<
			Extract<DeployError, { kind: "stateWriteFailed" }>["unrecorded"]
		>().toEqualTypeOf<ReadonlyArray<ResourceCurrentState>>();
	});
});

describe(provision, () => {
	it("should accept a single ProvisionOptions argument", () => {
		expectTypeOf(provision).parameter(0).toEqualTypeOf<ProvisionOptions>();
	});

	it("should reject credential together with registry", () => {
		expectTypeOf<{
			credential: Credential;
			environment: string;
			registry: DriverRegistry;
		}>().not.toExtend<ProvisionOptions>();
		expectTypeOf<{
			credential: Credential;
			environment: string;
		}>().toExtend<ProvisionOptions>();
	});

	it(RESOLVES_RESULT, () => {
		expectTypeOf<Awaited<ReturnType<typeof provision>>>().toEqualTypeOf<
			Result<DeployedState, DeployError>
		>();
	});
});

describe(publish, () => {
	it("should accept a single PublishOptions argument", () => {
		expectTypeOf(publish).parameter(0).toEqualTypeOf<PublishOptions>();
	});

	it("should reject credential together with registry", () => {
		expectTypeOf<{
			credential: Credential;
			environment: string;
			registry: DriverRegistry;
		}>().not.toExtend<PublishOptions>();
		expectTypeOf<{
			credential: Credential;
			environment: string;
		}>().toExtend<PublishOptions>();
	});

	it(RESOLVES_RESULT, () => {
		expectTypeOf<Awaited<ReturnType<typeof publish>>>().toEqualTypeOf<
			Result<DeployedState, DeployError>
		>();
	});
});

describe("Config", () => {
	it("should expose the root fields with environments required and extends typed as unknown", () => {
		expectTypeOf<keyof Config>().toEqualTypeOf<
			| "badges"
			| "codegen"
			| "displayNamePrefix"
			| "environments"
			| "extends"
			| "orphans"
			| "passes"
			| "places"
			| "plugins"
			| "products"
			| "state"
			| "universe"
		>();
		expectTypeOf<Config["extends"]>().toEqualTypeOf<unknown>();
		expectTypeOf<Record<string, never>>().not.toExtend<Config>();
		expectTypeOf<{ environments: Record<string, never> }>().toExtend<Config>();
	});
});

describe(defineConfig, () => {
	it("should keep the config's own fields readable on what it returns", () => {
		const config = defineConfig({
			environments: { production: {} },
			passes: {
				"vip-pass": {
					name: "VIP Pass",
					description: "Grants VIP perks.",
					icon: { "en-us": "assets/vip-icon.png" },
					price: 500,
				},
			},
		});

		expectTypeOf(config.passes!["vip-pass"]!.name).toEqualTypeOf<string | undefined>();
	});

	it("should return the config a sync config function produces", () => {
		expectTypeOf(defineConfig(syncConfigBuilder)).returns.toExtend<{
			environments: object;
		}>();
	});

	it("should return the config an async config function produces", () => {
		expectTypeOf(defineConfig(asyncConfigBuilder)).returns.resolves.toExtend<{
			environments: object;
		}>();
	});

	it("should describe both authored forms with ConfigInput", () => {
		expectTypeOf<typeof syncConfigBuilder>().toExtend<ConfigInput>();
		expectTypeOf<{ environments: { production: object } }>().toExtend<ConfigInput>();
	});
});

describe(loadConfig, () => {
	it("should accept an optional LoadConfigOptions argument", () => {
		expectTypeOf(loadConfig).parameter(0).toEqualTypeOf<LoadConfigOptions | undefined>();
	});

	it("should resolve to a Result of Config or ConfigError", () => {
		expectTypeOf<Awaited<ReturnType<typeof loadConfig>>>().toEqualTypeOf<
			Result<Config, ConfigError>
		>();
	});

	it("should expose configFile as an optional string on LoadConfigOptions", () => {
		expectTypeOf<LoadConfigOptions["configFile"]>().toEqualTypeOf<string | undefined>();
	});
});

describe("PlaceEntry", () => {
	it("should expose filePath plus the optional metadata fields at the root entry level", () => {
		expectTypeOf<keyof PlaceEntry>().toEqualTypeOf<
			| "description"
			| "displayName"
			| "filePath"
			| "icon"
			| "movedFrom"
			| "redacted"
			| "serverSize"
			| "templatePlaceId"
		>();
		expectTypeOf<PlaceEntry["filePath"]>().toEqualTypeOf<string | undefined>();
		expectTypeOf<PlaceEntry["serverSize"]>().toEqualTypeOf<number | undefined>();
	});
});

describe("ResolvedPlaceEntry", () => {
	it("should carry an optional placeId and templatePlaceId alongside the optional metadata fields", () => {
		expectTypeOf<keyof ResolvedPlaceEntry>().toEqualTypeOf<
			| "description"
			| "displayName"
			| "filePath"
			| "icon"
			| "movedFrom"
			| "placeId"
			| "redacted"
			| "serverSize"
			| "templatePlaceId"
		>();
		expectTypeOf<ResolvedPlaceEntry["placeId"]>().toEqualTypeOf<string | undefined>();
	});
});

describe("ResolvedConfig", () => {
	it("should narrow places to ResolvedPlaceEntry while keeping the loose authored shape on the other passthrough fields", () => {
		expectTypeOf<ResolvedConfig["places"]>().toEqualTypeOf<
			Record<string, ResourceEntry<ResolvedPlaceEntry>> | undefined
		>();
		expectTypeOf<ResolvedConfig["state"]>().toEqualTypeOf<Config["state"]>();
	});
});

describe("PlaceDesiredState", () => {
	it("should carry the file-backed fields under kind place", () => {
		expectTypeOf<PlaceDesiredState["kind"]>().toEqualTypeOf<"place">();
		expectTypeOf<PlaceDesiredState["placeId"]>().toEqualTypeOf<RobloxAssetId | undefined>();
		expectTypeOf<PlaceDesiredState["templatePlaceId"]>().toEqualTypeOf<
			RobloxAssetId | undefined
		>();
		expectTypeOf<PlaceDesiredState["fileHash"]>().toEqualTypeOf<Sha256Hex | undefined>();
		expectTypeOf<PlaceDesiredState["filePath"]>().toEqualTypeOf<string | undefined>();
		expectTypeOf<PlaceDesiredState["key"]>().toEqualTypeOf<ResourceKey>();
	});
});

describe("PlaceOutputs", () => {
	it("should carry a readonly versionNumber and the place icon asset IDs", () => {
		expectTypeOf<keyof PlaceOutputs>().toEqualTypeOf<
			"iconAssetIds" | "placeId" | "versionNumber"
		>();
		expectTypeOf<PlaceOutputs["placeId"]>().toEqualTypeOf<RobloxAssetId | undefined>();
		expectTypeOf<PlaceOutputs["versionNumber"]>().toEqualTypeOf<number | undefined>();
	});
});

describe("PlaceDriverDeps", () => {
	it("should expose client, icon, readFile, and universeId", () => {
		expectTypeOf<keyof PlaceDriverDependencies>().toEqualTypeOf<
			"client" | "icon" | "readFile" | "universeId"
		>();
		expectTypeOf<PlaceDriverDependencies["universeId"]>().toEqualTypeOf<RobloxAssetId>();
	});
});

describe(createPlaceDriver, () => {
	it("should return a ResourceDriver with create and an optional update", () => {
		type Driver = ReturnType<typeof createPlaceDriver>;

		expectTypeOf<Driver["create"]>().toBeFunction();
		expectTypeOf<Driver["update"]>().not.toBeUndefined();
	});
});

describe(getEnvironment, () => {
	it("should accept an optional argv array and an optional reader function", () => {
		expectTypeOf(getEnvironment)
			.parameter(0)
			.toEqualTypeOf<ReadonlyArray<string> | undefined>();
		expectTypeOf(getEnvironment)
			.parameter(1)
			.toEqualTypeOf<((name: string) => string | undefined) | undefined>();
	});

	it("should return a Result of the environment name or GetEnvironmentError", () => {
		expectTypeOf<ReturnType<typeof getEnvironment>>().toEqualTypeOf<
			Result<string, GetEnvironmentError>
		>();
	});

	it("should discriminate GetEnvironmentError across the missing and multiple variants", () => {
		expectTypeOf<GetEnvironmentError["kind"]>().toEqualTypeOf<
			"missingEnvironment" | "multipleEnvironments"
		>();
	});

	it("should attach values only to the multipleEnvironments variant", () => {
		expectTypeOf<
			Extract<GetEnvironmentError, { kind: "multipleEnvironments" }>["values"]
		>().toEqualTypeOf<ReadonlyArray<string>>();
	});
});
