import type { Credential, HttpClient, OpenCloudClientOptions, Result } from "@bedrock-rbx/ocale";
import { AssetsClient } from "@bedrock-rbx/ocale/assets";
import { BadgesClient } from "@bedrock-rbx/ocale/badges";
import { DeveloperProductsClient } from "@bedrock-rbx/ocale/developer-products";
import { GamePassesClient } from "@bedrock-rbx/ocale/game-passes";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import { UniversesClient } from "@bedrock-rbx/ocale/universes";

import type { Except } from "type-fest";

import { createBadgeDriver } from "../adapters/badge-driver.ts";
import { createDeveloperProductDriver } from "../adapters/developer-product-driver.ts";
import { createGamePassDriver } from "../adapters/game-pass-driver.ts";
import { createPlaceDriver } from "../adapters/place-driver.ts";
import { createUniverseDriver } from "../adapters/universe-driver.ts";
import { resolveUniverseId } from "../core/resolve-roblox-id.ts";
import type { ResolvedConfig } from "../core/schema.ts";
import type { DriverRegistry, ResourceDriver } from "../ports/resource-driver.ts";
import { asRobloxAssetId } from "../types/ids.ts";
import type { MissingCredentialError } from "./build-state-port.ts";

/**
 * Failure surfaced when default-constructing a registry needs a config
 * field that is not present. The deploy boundary wraps this in a
 * `DeployError` so the caller sees a typed Result instead of a downstream
 * driver error.
 *
 * @since 0.1.0
 */
export interface RegistryConfigError {
	/** Suggested fix routed back to the caller. */
	readonly hint: string;
	/** Literal discriminator for narrowing. */
	readonly kind: "registryConfigMissing";
	/** Which config field was missing. */
	readonly missing: "universeId";
}

/** Inputs for {@link buildDefaultRegistry}. */
interface BuildDefaultRegistryDependencies {
	/**
	 * Resolved project config; supplies `universe.universeId` and is read for
	 * nothing else.
	 */
	readonly config: ResolvedConfig;
	/**
	 * Authentication for every Open Cloud client the registry builds. When
	 * given, `BEDROCK_API_KEY` is not read. Pass `credential` or set
	 * `BEDROCK_API_KEY`.
	 */
	readonly credential?: Credential | undefined;
	/**
	 * Reads an environment variable; injected so tests stay free of
	 * `process.env`. Not called for `BEDROCK_API_KEY` when `credential` is
	 * given.
	 */
	readonly getEnv: (name: string) => string | undefined;
	/**
	 * Sends every Open Cloud request the registry's clients make. Defaults to
	 * the global `fetch` transport when absent. Icon downloads from the CDN
	 * (the signed-URL step of an asset download) still use the global `fetch`.
	 *
	 * @since 0.5.1
	 */
	readonly httpClient?: HttpClient | undefined;
	/** Reader plumbed into kind-specific drivers that ingest file bytes. */
	readonly readFile: (path: string) => Promise<Uint8Array>;
}

interface AssembleRegistryInputs {
	readonly clientOptions: OpenCloudClientOptions;
	readonly readFile: (path: string) => Promise<Uint8Array>;
	readonly universeId: ReturnType<typeof asRobloxAssetId>;
}

/**
 * Construct the default `DriverRegistry` from `config.universe.universeId`
 * and `deps.credential`. Without a `credential`, reads `BEDROCK_API_KEY` via
 * the injected `getEnv` seam. With `deps.httpClient`, every client sends
 * its Open Cloud requests through it. Surfaces `missingCredential` or
 * `registryConfigMissing` as typed Results instead of throwing.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { buildDefaultRegistry } from "@bedrock-rbx/core";
 *
 * const registry = buildDefaultRegistry({
 *     config: {
 *         environments: { production: {} },
 *         state: { backend: "gist", gistId: "abc" },
 *         universe: { universeId: "1234567890" },
 *     },
 *     getEnv: () => "rbx-test",
 *     readFile: async () => new Uint8Array(),
 * });
 *
 * expect(registry.success).toBeTrue();
 * ```
 *
 * @param deps - Validated config plus credential and file-reader seams.
 * @returns A `DriverRegistry` on success, or a typed Err describing the
 * missing API key or the missing universe declaration.
 */
export function buildDefaultRegistry(
	deps: BuildDefaultRegistryDependencies,
): Result<DriverRegistry, MissingCredentialError | RegistryConfigError> {
	const clientOptions = resolveClientOptions(deps);
	if (clientOptions === undefined) {
		return missingApiKey();
	}

	const rawUniverseId = resolveUniverseId(deps.config.universe);
	if (rawUniverseId === undefined) {
		return missingUniverseId();
	}

	return {
		data: assembleRegistry({
			clientOptions,
			readFile: deps.readFile,
			universeId: asRobloxAssetId(rawUniverseId),
		}),
		success: true,
	};
}

/**
 * Construct the default universe Driver, which needs no universe ID. A
 * Deploy uses it to create a universe the config names no ID for.
 *
 * @param deps - Credential, transport, and file-reader seams.
 * @returns The universe Driver, or the missing API key.
 */
export function buildUniverseDriver(
	deps: Except<BuildDefaultRegistryDependencies, "config">,
): Result<ResourceDriver<"universe">, MissingCredentialError> {
	const clientOptions = resolveClientOptions(deps);
	if (clientOptions === undefined) {
		return missingApiKey();
	}

	return {
		data: createUniverseDriver({
			icon: { assets: new AssetsClient(clientOptions), readFile: deps.readFile },
			places: new PlacesClient(clientOptions),
			universes: new UniversesClient(clientOptions),
		}),
		success: true,
	};
}

function apiKeyCredential(
	readEnvironment: (name: string) => string | undefined,
): Credential | undefined {
	const apiKey = readEnvironment("BEDROCK_API_KEY");
	return apiKey === undefined ? undefined : { apiKey, kind: "apiKey" };
}

function resolveClientOptions(
	deps: Except<BuildDefaultRegistryDependencies, "config">,
): OpenCloudClientOptions | undefined {
	const credential = deps.credential ?? apiKeyCredential(deps.getEnv);
	if (credential === undefined) {
		return undefined;
	}

	return deps.httpClient === undefined
		? { credential }
		: { credential, httpClient: deps.httpClient };
}

function missingApiKey(): Result<never, MissingCredentialError> {
	return {
		err: {
			kind: "missingCredential",
			purpose: "registry",
			variable: "BEDROCK_API_KEY",
		},
		success: false,
	};
}

function missingUniverseId(): Result<DriverRegistry, RegistryConfigError> {
	return {
		err: {
			hint: "declare universe.universeId in bedrock.config.ts",
			kind: "registryConfigMissing",
			missing: "universeId",
		},
		success: false,
	};
}

function assembleRegistry({
	clientOptions,
	readFile,
	universeId,
}: AssembleRegistryInputs): DriverRegistry {
	const assets = new AssetsClient(clientOptions);
	const badges = new BadgesClient(clientOptions);
	const developerProducts = new DeveloperProductsClient(clientOptions);
	const gamePasses = new GamePassesClient(clientOptions);
	const places = new PlacesClient(clientOptions);
	const universes = new UniversesClient(clientOptions);

	return {
		badge: createBadgeDriver({ assets, client: badges, readFile, universeId, universes }),
		developerProduct: createDeveloperProductDriver({
			assets,
			client: developerProducts,
			readFile,
			universeId,
		}),
		gamePass: createGamePassDriver({ assets, client: gamePasses, readFile, universeId }),
		place: createPlaceDriver({
			client: places,
			icon: { assets, universes },
			readFile,
			universeId,
		}),
		universe: createUniverseDriver({ icon: { assets, readFile }, places, universes }),
	};
}
