import { dirname, join } from "node:path";
import { assert, describe, it, vi } from "vitest";

import { migrateMantleState } from "./migrate-mantle-state.ts";

const VALID_HASH = "908498abb7f4fca2b7d2b050bfe7c48c009202fabd85f489b03bb19ac6e0b1d9";
const PROD_HASH = "804a980a447b7fb258cb2d64b8e3e4bbf323ea76b203510457a14cfd536c1970";
const SAMPLE_HASH = "86890ed405cabad0fcdabf52225d528981790fa551e915c070348761c28373c1";

const SINGLE_ENV_YAML = `
version: "6"
environments:
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
`;

const SINGLE_ENV_WITH_PLACE_YAML = `
version: "6"
environments:
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: place_start
      inputs:
        place:
          isStart: true
      outputs:
        place:
          assetId: 17613681043
      dependencies:
        - experience_singleton
    - id: placeFile_start
      inputs:
        placeFile:
          filePath: place.rbxl
          fileHash: ${VALID_HASH}
      outputs:
        placeFile:
          version: 53
      dependencies:
        - place_start
        - experience_singleton
`;

const PASS_YAML = `
version: "6"
environments:
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: pass_1-example
      inputs:
        pass:
          name: Example Pass
          description: This is an example pass.
          price: 5
          iconFilePath: assets/marketing/example-icon.png
          iconFileHash: ${SAMPLE_HASH}
      outputs:
        pass:
          assetId: 838509486
          iconAssetId: 18109205439
      dependencies:
        - experience_singleton
`;

const BADGE_RESOURCE_YAML = `
    - id: badge_1-example
      inputs:
        badge:
          name: Welcome Badge
          description: ~
          enabled: true
          iconFilePath: assets/badges/example-badge.png
      outputs:
        badge:
          assetId: 3630460038655754
          initialIconAssetId: 17613681847
      dependencies:
        - experience_singleton
`;

const BADGE_YAML = `
version: "6"
environments:
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []${BADGE_RESOURCE_YAML}    - id: badgeIcon_1-example
      inputs:
        badgeIcon:
          filePath: assets/badges/example-badge.png
          fileHash: ${SAMPLE_HASH}
      outputs:
        badgeIcon:
          assetId: 17622418492
      dependencies:
        - badge_1-example
`;

const BADGE_WITHOUT_ICON_YAML = `
version: "6"
environments:
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []${BADGE_RESOURCE_YAML}`;

const UNIVERSE_ICON_YAML = `
version: "6"
environments:
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: experienceIcon_singleton
      inputs:
        experienceIcon:
          filePath: assets/marketing/icon.png
          fileHash: ${SAMPLE_HASH}
      outputs:
        experienceIcon:
          assetId: 707633946677216
      dependencies:
        - experience_singleton
`;

const PRODUCT_WITH_ICON_YAML = `
version: "6"
environments:
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: product_1-gem-pack
      inputs:
        product:
          name: Gem Pack
          description: Stocks the player up with 1,000 premium gems.
          price: 100
      outputs:
        product:
          assetId: 1835296153
          productId: 58109926
      dependencies:
        - experience_singleton
    - id: productIcon_1-gem-pack
      inputs:
        productIcon:
          filePath: assets/marketing/gem-pack.png
          fileHash: ${SAMPLE_HASH}
      outputs:
        productIcon:
          assetId: 18280868488
      dependencies:
        - product_1-gem-pack
`;

const PRODUCT_WITHOUT_ICON_YAML = `
version: "6"
environments:
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: product_1-coin-pack
      inputs:
        product:
          name: Coin Pack
          description: Adds 500 coins to the player's wallet.
          price: 50
      outputs:
        product:
          assetId: 1835296153
          productId: 58109926
      dependencies:
        - experience_singleton
`;

const ORPHAN_PRODUCT_ICON_YAML = `
version: "6"
environments:
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: productIcon_1-orphan
      inputs:
        productIcon:
          filePath: assets/marketing/orphan.png
          fileHash: ${SAMPLE_HASH}
      outputs:
        productIcon:
          assetId: 18280868488
      dependencies:
        - experience_singleton
`;

const TWO_ENV_PRODUCT_PRICE_YAML = `
version: "6"
environments:
  development:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 1111111111
          startPlaceId: 2222222222
      dependencies: []
    - id: product_1-gem-pack
      inputs:
        product:
          name: Gem Pack
          description: Stocks the player up with 1,000 premium gems.
          price: 50
      outputs:
        product:
          assetId: 1835296153
          productId: 58109901
      dependencies:
        - experience_singleton
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: product_1-gem-pack
      inputs:
        product:
          name: Gem Pack
          description: Stocks the player up with 1,000 premium gems.
          price: 100
      outputs:
        product:
          assetId: 1835296153
          productId: 58109926
      dependencies:
        - experience_singleton
`;

const TWO_ENV_PRODUCT_MISSING_YAML = `
version: "6"
environments:
  development:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 1111111111
          startPlaceId: 2222222222
      dependencies: []
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: product_1-gem-pack
      inputs:
        product:
          name: Gem Pack
          description: Stocks the player up with 1,000 premium gems.
          price: 100
      outputs:
        product:
          assetId: 1835296153
          productId: 58109926
      dependencies:
        - experience_singleton
`;

const TWO_ENV_PLACE_YAML = `
version: "6"
environments:
  development:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 1111111111
          startPlaceId: 2222222222
      dependencies: []
    - id: place_start
      inputs:
        place:
          isStart: true
      outputs:
        place:
          assetId: 2222222222
      dependencies: []
    - id: placeFile_start
      inputs:
        placeFile:
          filePath: place.rbxl
          fileHash: ${VALID_HASH}
      outputs:
        placeFile:
          version: 7
      dependencies: []
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: place_start
      inputs:
        place:
          isStart: true
      outputs:
        place:
          assetId: 17613681043
      dependencies: []
    - id: placeFile_start
      inputs:
        placeFile:
          filePath: place.rbxlx
          fileHash: ${PROD_HASH}
      outputs:
        placeFile:
          version: 12
      dependencies: []
`;

const TWO_ENV_PLACE_SAME_PATH_YAML = `
version: "6"
environments:
  development:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 1111111111
          startPlaceId: 2222222222
      dependencies: []
    - id: place_start
      inputs:
        place:
          isStart: true
      outputs:
        place:
          assetId: 2222222222
      dependencies: []
    - id: placeFile_start
      inputs:
        placeFile:
          filePath: place.rbxl
          fileHash: ${VALID_HASH}
      outputs:
        placeFile:
          version: 7
      dependencies: []
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: place_start
      inputs:
        place:
          isStart: true
      outputs:
        place:
          assetId: 17613681043
      dependencies: []
    - id: placeFile_start
      inputs:
        placeFile:
          filePath: place.rbxl
          fileHash: ${VALID_HASH}
      outputs:
        placeFile:
          version: 12
      dependencies: []
`;

const ORPHAN_PLACE_YAML = `
version: "6"
environments:
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: place_orphan
      inputs:
        place:
          isStart: false
      outputs:
        place:
          assetId: 9999999999
      dependencies: []
`;

const TWO_ENV_YAML = `
version: "6"
environments:
  development:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 1111111111
          startPlaceId: 2222222222
      dependencies: []
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
`;

const DEFERRED_KIND_YAML = `
version: "6"
environments:
  production:
    - id: experience_singleton
      inputs:
        experience:
          groupId: ~
      outputs:
        experience:
          assetId: 6031475575
          startPlaceId: 17613681043
      dependencies: []
    - id: imageAsset_logo
      inputs:
        imageAsset: {}
      dependencies: []
    - id: audioAsset_theme
      inputs:
        audioAsset: {}
      dependencies: []
    - id: assetAlias_logo
      inputs:
        assetAlias: {}
      dependencies: []
    - id: notification_welcome
      inputs:
        notification: {}
      dependencies: []
    - id: experienceThumbnail_hero
      inputs:
        experienceThumbnail: {}
      dependencies: []
    - id: experienceThumbnailOrder_singleton
      inputs:
        experienceThumbnailOrder: {}
      dependencies: []
`;

function utf8(content: string): Uint8Array {
	const encoder = new TextEncoder();
	return encoder.encode(content);
}

function fakeReadFile(content: string): (path: string) => Promise<Uint8Array> {
	return async () => utf8(content);
}

function fakeFs(
	files: ReadonlyMap<string, "missing" | Uint8Array>,
): (path: string) => Promise<Uint8Array> {
	return async (filePath) => {
		const entry = files.get(filePath);
		if (entry === undefined || entry === "missing") {
			throw Object.assign(new Error(`not found: ${filePath}`), { code: "ENOENT" });
		}

		return entry;
	};
}

async function readFileMissingAsync(): Promise<Uint8Array> {
	throw Object.assign(new Error("not found"), { code: "ENOENT" });
}

const ICON_BYTES = utf8("a");
const ICON_BYTES_SHA256 = "ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb";

/**
 * Resolve `iconPath` against the directory holding `stateFilePath` the same
 * way `recomputeIconHashes` does so the fakeFs Map keys match on every
 * platform. On Windows `path.join` produces backslash-separated paths;
 * encoding the expected key here keeps the test fixtures cross-platform
 * without forcing production code to pick a single separator.
 *
 * @param stateFilePath - State-file path the migrator was invoked with.
 * @param iconPath - Icon path as recorded in the Mantle state YAML.
 * @returns Platform-native absolute key the production code passes to
 *   `readFile`.
 */
function iconFsKey(stateFilePath: string, iconPath: string): string {
	return join(dirname(stateFilePath), iconPath);
}

describe(migrateMantleState, () => {
	it("should return stateFileNotFound when readFile reports the file is missing", async ({
		expect,
	}) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: readFileMissingAsync,
			stateFilePath: "/tmp/missing.mantle-state.yml",
		});

		assert(!result.success);
		assert(result.err.kind === "stateFileNotFound");

		expect(result.err.kind).toBe("stateFileNotFound");
		expect(result.err.path).toBe("/tmp/missing.mantle-state.yml");
	});

	it("should migrate supplied bytes without reading the state file from disk", async ({
		expect,
	}) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: readFileMissingAsync,
			stateFileBytes: utf8(SINGLE_ENV_YAML),
			stateFilePath: "/tmp/never-read.mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.universe!.universeId).toBe("6031475575");
		expect(Object.keys(result.data.statesByEnvironment)).toStrictEqual(["production"]);
	});

	it("should propagate stateParseFailed when the YAML is malformed", async ({ expect }) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(":\nthis is: : invalid yaml ::"),
			stateFilePath: ".mantle-state.yml",
		});

		assert(!result.success);
		assert(result.err.kind === "stateParseFailed");

		expect(result.err.kind).toBe("stateParseFailed");
		expect(result.err.path).toBe(".mantle-state.yml");
	});

	it("should propagate unsupportedMantleStateVersion when the input is not v6", async ({
		expect,
	}) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile('version: "5"\nenvironments:\n  production: []\n'),
			stateFilePath: ".mantle-state.yml",
		});

		assert(!result.success);
		assert(result.err.kind === "unsupportedMantleStateVersion");

		expect(result.err.kind).toBe("unsupportedMantleStateVersion");
		expect(result.err.found).toBe("5");
	});

	it("should produce a placeholder report whose config declares each environment", async ({
		expect,
	}) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(SINGLE_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(Object.keys(result.data.config.environments)).toStrictEqual(["production"]);
		expect(result.data.config.environments["production"]).toStrictEqual({});
	});

	it("should produce a BedrockState carrying the folded universe resource per environment", async ({
		expect,
	}) => {
		expect.assertions(4);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(SINGLE_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		assert(state !== undefined);

		const [resource] = state.resources;
		assert(resource !== undefined);
		assert(resource.kind === "universe");

		expect(state.environment).toBe("production");
		expect(state.version).toBe(1);
		expect(resource.universeId).toBe("6031475575");
		expect(resource.outputs.rootPlaceId).toBe("17613681043");
	});

	it("should emit zero warnings and a zeroed summary in the skeleton", async ({ expect }) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(SINGLE_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.warnings).toStrictEqual([]);
		expect(result.data.summary).toStrictEqual({
			ambiguousCount: 0,
			blockedCount: 0,
			deferredCount: 0,
			interpretiveCount: 0,
		});
	});

	it("should serialize the folded config as a defineConfig TypeScript module", async ({
		expect,
	}) => {
		expect.assertions(3);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(SINGLE_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.configFileContent).toContain(
			'import { defineConfig } from "@bedrock-rbx/core/config"',
		);
		expect(result.data.configFileContent).toContain("export default defineConfig({");
		expect(result.data.configFileContent).toContain('universeId: "6031475575"');
	});

	it("should expose universe.universeId on the resolved Config", async ({ expect }) => {
		expect.assertions(1);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(SINGLE_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.universe!.universeId).toBe("6031475575");
	});

	it("should carry the mantle groupId into the universe config but not into State", async ({
		expect,
	}) => {
		expect.assertions(4);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(SINGLE_ENV_YAML.replace("groupId: ~", "groupId: 12345")),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		assert(state !== undefined);

		const [resource] = state.resources;
		assert(resource !== undefined);

		expect(result.data.config.universe!.groupId).toBe("12345");
		expect(result.data.configFileContent).toContain('groupId: "12345"');
		expect(result.data.warnings).toStrictEqual([]);
		expect(resource).not.toHaveProperty("groupId");
	});

	it("should return primaryEnvironmentRequired with an empty available list when no environments are declared", async ({
		expect,
	}) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile('version: "6"\nenvironments: {}\n'),
			stateFilePath: ".mantle-state.yml",
		});

		assert(!result.success);
		assert(result.err.kind === "primaryEnvironmentRequired");

		expect(result.err.kind).toBe("primaryEnvironmentRequired");
		expect(result.err.available).toStrictEqual([]);
	});

	it("should require primaryEnvironment when the input declares more than one environment", async ({
		expect,
	}) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(TWO_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(!result.success);
		assert(result.err.kind === "primaryEnvironmentRequired");

		expect(result.err.kind).toBe("primaryEnvironmentRequired");
		expect(result.err.available).toStrictEqual(["development", "production"]);
	});

	it("should reject a primaryEnvironment that is not present in the input", async ({
		expect,
	}) => {
		expect.assertions(3);

		const result = await migrateMantleState({
			configFormat: "typescript",
			primaryEnvironment: "staging",
			readFile: fakeReadFile(TWO_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(!result.success);
		assert(result.err.kind === "primaryEnvironmentNotFound");

		expect(result.err.kind).toBe("primaryEnvironmentNotFound");
		expect(result.err.primary).toBe("staging");
		expect(result.err.available).toStrictEqual(["development", "production"]);
	});

	it("should write per-environment universeId overlays for every environment when universes diverge across the input", async ({
		expect,
	}) => {
		expect.assertions(3);

		const result = await migrateMantleState({
			configFormat: "typescript",
			primaryEnvironment: "development",
			readFile: fakeReadFile(TWO_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const { environments, universe } = result.data.config;
		const { development, production } = environments;
		assert(development !== undefined);
		assert(production !== undefined);
		assert(development.universe !== undefined);
		assert(production.universe !== undefined);

		// Divergent universes factorize into per-environment overlays, leaving
		// the root with no universe block to hoist.
		expect(universe).toBeUndefined();
		expect(development.universe.universeId).toBe("1111111111");
		expect(production.universe.universeId).toBe("6031475575");
	});

	it("should keep each environment's BedrockState truthful to its own deployed values", async ({
		expect,
	}) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			primaryEnvironment: "production",
			readFile: fakeReadFile(TWO_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const { development, production } = result.data.statesByEnvironment;
		assert(development !== undefined && production !== undefined);

		const [developmentUniverse] = development.resources;
		const [productionUniverse] = production.resources;
		assert(developmentUniverse !== undefined && productionUniverse !== undefined);
		assert(developmentUniverse.kind === "universe" && productionUniverse.kind === "universe");

		expect(developmentUniverse.universeId).toBe("1111111111");
		expect(productionUniverse.universeId).toBe("6031475575");
	});

	it("should surface internalError when validateConfig rejects a migrator-emitted config", async ({
		expect,
	}) => {
		expect.assertions(3);

		const yamlWithInvalidEnvironmentName = `
version: "6"
environments:
  "has spaces":
    - id: experience_singleton
      inputs:
        experience: {}
      outputs:
        experience:
          assetId: 1
          startPlaceId: 2
      dependencies: []
`;

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(yamlWithInvalidEnvironmentName),
			stateFilePath: ".mantle-state.yml",
		});

		assert(!result.success);
		assert(result.err.kind === "internalError");
		assert(result.err.cause.kind === "validationFailed");

		expect(result.err.cause.kind).toBe("validationFailed");
		expect(result.err.cause.sourceFile).toBe("<migrate-mantle-state>");
		expect(result.err.reason).toBe("migrator emitted a config that failed validateConfig");
	});

	it("should re-throw a non-missing-file readFile error so callers see permission failures", async ({
		expect,
	}) => {
		expect.assertions(1);

		const denied = Object.assign(new Error("denied"), { code: "EPERM" });
		const promise = migrateMantleState({
			configFormat: "typescript",
			readFile: async () => {
				throw denied;
			},
			stateFilePath: "/etc/locked.mantle-state.yml",
		});

		await expect(promise).rejects.toThrow("denied");
	});

	it("should re-throw a non-object readFile rejection rather than treat it as a missing file", async ({
		expect,
	}) => {
		expect.assertions(1);

		const promise = migrateMantleState({
			configFormat: "typescript",
			readFile: async () => {
				// eslint-disable-next-line ts/only-throw-error -- testing the non-object branch of isFileMissing
				throw "string-shaped failure";
			},
			stateFilePath: "/tmp/.mantle-state.yml",
		});

		await expect(promise).rejects.toBe("string-shaped failure");
	});

	it("should re-throw a null readFile rejection rather than treat it as a missing file", async ({
		expect,
	}) => {
		expect.assertions(1);

		const promise = migrateMantleState({
			configFormat: "typescript",
			readFile: async () => {
				// eslint-disable-next-line unicorn/no-null, ts/only-throw-error -- testing the null branch of isFileMissing
				throw null;
			},
			stateFilePath: "/tmp/.mantle-state.yml",
		});

		await expect(promise).rejects.toBeNull();
	});

	it("should re-throw a readFile rejection whose object lacks a code property", async ({
		expect,
	}) => {
		expect.assertions(1);

		const bare = new Error("bare error without code");
		const promise = migrateMantleState({
			configFormat: "typescript",
			readFile: async () => {
				throw bare;
			},
			stateFilePath: "/tmp/.mantle-state.yml",
		});

		await expect(promise).rejects.toBe(bare);
	});

	it("should project pass resources into the resolved Config.passes record", async ({
		expect,
	}) => {
		expect.assertions(1);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(PASS_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.passes).toStrictEqual({
			"1-example": {
				name: "Example Pass",
				description: "This is an example pass.",
				icon: { "en-us": "assets/marketing/example-icon.png" },
				price: 5,
			},
		});
	});

	it("should emit a kind: gamePass resource carrying the recomputed icon hash from disk", async ({
		expect,
	}) => {
		expect.assertions(4);

		const files = new Map<string, "missing" | Uint8Array>([
			[".mantle-state.yml", utf8(PASS_YAML)],
			[iconFsKey(".mantle-state.yml", "assets/marketing/example-icon.png"), ICON_BYTES],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		assert(state !== undefined);

		const pass = state.resources.find((resource) => resource.kind === "gamePass");
		assert(pass !== undefined);

		expect(pass.key).toBe("1-example");
		expect(pass.iconFileHashes).toStrictEqual({ "en-us": ICON_BYTES_SHA256 });
		expect(pass.outputs.assetId).toBe("838509486");
		expect(result.data.warnings).toStrictEqual([]);
	});

	it("should resolve the icon path relative to the state file's directory", async ({
		expect,
	}) => {
		expect.assertions(1);

		const files = new Map<string, "missing" | Uint8Array>([
			["/tmp/project/.mantle-state.yml", utf8(PASS_YAML)],
			[
				iconFsKey("/tmp/project/.mantle-state.yml", "assets/marketing/example-icon.png"),
				ICON_BYTES,
			],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: "/tmp/project/.mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const pass = state!.resources.find((resource) => resource.kind === "gamePass");
		assert(pass !== undefined);

		expect(pass.iconFileHashes).toStrictEqual({ "en-us": ICON_BYTES_SHA256 });
	});

	it("should emit an ambiguous warning and fall back to the Mantle hash when an icon is missing", async ({
		expect,
	}) => {
		expect.assertions(5);

		const files = new Map<string, "missing" | Uint8Array>([
			[".mantle-state.yml", utf8(PASS_YAML)],
			[iconFsKey(".mantle-state.yml", "assets/marketing/example-icon.png"), "missing"],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const pass = state!.resources.find((resource) => resource.kind === "gamePass");
		assert(pass !== undefined);

		expect(pass.iconFileHashes).toStrictEqual({ "en-us": SAMPLE_HASH });
		expect(result.data.warnings).toHaveLength(1);

		const [warning] = result.data.warnings;
		assert(warning !== undefined);
		assert(warning.kind === "ambiguous");

		expect(warning.kind).toBe("ambiguous");
		expect(warning.mantlePath).toBe("production.pass_1-example");
		expect(warning.hint).toContain(
			iconFsKey(".mantle-state.yml", "assets/marketing/example-icon.png"),
		);
	});

	it("should emit an ambiguous warning and fall back to the Mantle hash when a badge icon is missing", async ({
		expect,
	}) => {
		expect.assertions(5);

		const files = new Map<string, "missing" | Uint8Array>([
			[".mantle-state.yml", utf8(BADGE_YAML)],
			[iconFsKey(".mantle-state.yml", "assets/badges/example-badge.png"), "missing"],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const badge = state!.resources.find((resource) => resource.kind === "badge");
		assert(badge !== undefined);

		expect(badge.iconFileHashes).toStrictEqual({ "en-us": SAMPLE_HASH });
		expect(result.data.warnings).toHaveLength(1);

		const [warning] = result.data.warnings;
		assert(warning !== undefined);
		assert(warning.kind === "ambiguous");

		expect(warning.kind).toBe("ambiguous");
		expect(warning.mantlePath).toBe("production.badge_1-example");
		expect(warning.hint).toContain(
			iconFsKey(".mantle-state.yml", "assets/badges/example-badge.png"),
		);
	});

	it("should fall back to the all-zero hash when a badge icon is missing and has no badgeIcon partner", async ({
		expect,
	}) => {
		expect.assertions(3);

		const files = new Map<string, "missing" | Uint8Array>([
			[".mantle-state.yml", utf8(BADGE_WITHOUT_ICON_YAML)],
			[iconFsKey(".mantle-state.yml", "assets/badges/example-badge.png"), "missing"],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const badge = state!.resources.find((resource) => resource.kind === "badge");
		assert(badge !== undefined);

		expect(badge.iconFileHashes).toStrictEqual({ "en-us": "0".repeat(64) });
		expect(result.data.warnings).toHaveLength(1);
		expect(result.data.warnings[0]).toMatchObject({
			kind: "ambiguous",
			mantlePath: "production.badge_1-example",
		});
	});

	it("should fall back to the Mantle hash for any readFile rejection, not just ENOENT", async ({
		expect,
	}) => {
		expect.assertions(2);

		// The state file is read first; every later read is an icon read, which
		// rejects with a non-Error value to exercise that branch.
		const readFileAsync = vi
			.fn<(path: string) => Promise<Uint8Array>>()
			.mockResolvedValueOnce(utf8(PASS_YAML))
			.mockRejectedValue("permission denied");

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: readFileAsync,
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const pass = state!.resources.find((resource) => resource.kind === "gamePass");
		assert(pass !== undefined);

		expect(pass.iconFileHashes).toStrictEqual({ "en-us": SAMPLE_HASH });
		expect(result.data.summary.ambiguousCount).toBe(1);
	});

	it("should omit Config.passes entirely when no pass resources are present", async ({
		expect,
	}) => {
		expect.assertions(1);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(SINGLE_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect("passes" in result.data.config).toBeFalse();
	});

	it("should fold the experience icon into universe.icon and carry its state over", async ({
		expect,
	}) => {
		expect.assertions(3);

		const files = new Map<string, "missing" | Uint8Array>([
			[".mantle-state.yml", utf8(UNIVERSE_ICON_YAML)],
			[iconFsKey(".mantle-state.yml", "assets/marketing/icon.png"), ICON_BYTES],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const universe = state!.resources.find((resource) => resource.kind === "universe");

		expect(result.data.config.universe!.icon).toStrictEqual({
			"en-us": "assets/marketing/icon.png",
		});
		expect(universe).toMatchObject({
			icon: { "en-us": "assets/marketing/icon.png" },
			iconFileHashes: { "en-us": ICON_BYTES_SHA256 },
			outputs: {
				iconAssetIds: { "en-us": "707633946677216" },
				iconStartPlaceId: "17613681043",
				rootPlaceId: "17613681043",
			},
		});
		expect(result.data.warnings).toStrictEqual([]);
	});

	it("should warn about an experience icon under a key other than singleton and not migrate it", async ({
		expect,
	}) => {
		expect.assertions(3);

		const files = new Map<string, "missing" | Uint8Array>([
			[
				".mantle-state.yml",
				utf8(
					UNIVERSE_ICON_YAML.replace(
						"experienceIcon_singleton",
						"experienceIcon_alternate",
					),
				),
			],
			[iconFsKey(".mantle-state.yml", "assets/marketing/icon.png"), ICON_BYTES],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const universe = state!.resources.find((resource) => resource.kind === "universe");

		expect(result.data.config.universe).not.toHaveProperty("icon");
		expect(universe).not.toHaveProperty("icon");
		expect(result.data.warnings).toStrictEqual([
			{
				hint: "Mantle records the experience icon only as experienceIcon_singleton, so this resource was not migrated. Set universe.icon in the config if bedrock should manage the icon.",
				kind: "ambiguous",
				mantlePath: "production.experienceIcon_alternate",
			},
		]);
	});

	it("should fall back to the mantle-recorded hash when the experience icon file is missing", async ({
		expect,
	}) => {
		expect.assertions(2);

		const files = new Map<string, "missing" | Uint8Array>([
			[".mantle-state.yml", utf8(UNIVERSE_ICON_YAML)],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const universe = state!.resources.find((resource) => resource.kind === "universe");

		expect(universe).toMatchObject({ iconFileHashes: { "en-us": SAMPLE_HASH } });
		expect(result.data.warnings).toStrictEqual([
			{
				hint: `Could not read icon file at ${iconFsKey(".mantle-state.yml", "assets/marketing/icon.png")}; verify the file's location relative to the state file or correct the icon entry before re-running.`,
				kind: "ambiguous",
				mantlePath: "production.experienceIcon_singleton",
			},
		]);
	});

	it("should recompute icon hashes for products with icons", async ({ expect }) => {
		expect.assertions(2);

		const files = new Map<string, "missing" | Uint8Array>([
			[".mantle-state.yml", utf8(PRODUCT_WITH_ICON_YAML)],
			[iconFsKey(".mantle-state.yml", "assets/marketing/gem-pack.png"), ICON_BYTES],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const product = state!.resources.find((resource) => resource.kind === "developerProduct");
		assert(product !== undefined);

		expect(product.iconFileHashes).toStrictEqual({ "en-us": ICON_BYTES_SHA256 });
		expect(result.data.warnings).toStrictEqual([]);
	});

	it("should omit products without icons from the recomputed product map", async ({ expect }) => {
		expect.assertions(3);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(PRODUCT_WITHOUT_ICON_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const product = state!.resources.find((resource) => resource.kind === "developerProduct");
		assert(product !== undefined);

		expect(product.iconFileHashes).toBeUndefined();
		expect(product.icon).toBeUndefined();
		expect(result.data.warnings).toStrictEqual([]);
	});

	it("should fall back to the mantle-recorded hash when a product icon file is missing", async ({
		expect,
	}) => {
		expect.assertions(1);

		const files = new Map<string, "missing" | Uint8Array>([
			[".mantle-state.yml", utf8(PRODUCT_WITH_ICON_YAML)],
			[iconFsKey(".mantle-state.yml", "assets/marketing/gem-pack.png"), "missing"],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const product = state!.resources.find((resource) => resource.kind === "developerProduct");
		assert(product !== undefined);

		expect(product.iconFileHashes).toStrictEqual({ "en-us": SAMPLE_HASH });
	});

	it("should emit an ambiguous warning for a missing product icon file", async ({ expect }) => {
		expect.assertions(3);

		const files = new Map<string, "missing" | Uint8Array>([
			[".mantle-state.yml", utf8(PRODUCT_WITH_ICON_YAML)],
			[iconFsKey(".mantle-state.yml", "assets/marketing/gem-pack.png"), "missing"],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.warnings).toHaveLength(1);

		const [warning] = result.data.warnings;
		assert(warning !== undefined);
		assert(warning.kind === "ambiguous");

		expect(warning.mantlePath).toBe("production.product_1-gem-pack");
		expect(warning.hint).toContain(
			iconFsKey(".mantle-state.yml", "assets/marketing/gem-pack.png"),
		);
	});

	it("should expose a product with an icon on the resolved Config.products record", async ({
		expect,
	}) => {
		expect.assertions(2);

		const files = new Map<string, "missing" | Uint8Array>([
			[".mantle-state.yml", utf8(PRODUCT_WITH_ICON_YAML)],
			[iconFsKey(".mantle-state.yml", "assets/marketing/gem-pack.png"), ICON_BYTES],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.products).toStrictEqual({
			"1-gem-pack": {
				name: "Gem Pack",
				description: "Stocks the player up with 1,000 premium gems.",
				icon: { "en-us": "assets/marketing/gem-pack.png" },
				price: 100,
			},
		});

		expect(result.data.warnings).toStrictEqual([]);
	});

	it("should emit a developerProduct resource with recomputed icon hash and Mantle outputs", async ({
		expect,
	}) => {
		expect.assertions(5);

		const files = new Map<string, "missing" | Uint8Array>([
			[".mantle-state.yml", utf8(PRODUCT_WITH_ICON_YAML)],
			[iconFsKey(".mantle-state.yml", "assets/marketing/gem-pack.png"), ICON_BYTES],
		]);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeFs(files),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		const product = state!.resources.find((resource) => resource.kind === "developerProduct");
		assert(product !== undefined);

		expect(product.key).toBe("1-gem-pack");
		// Mantle's outputs.assetId is the canonical marketplace product id;
		// bedrock stamps it under outputs.productId because Open Cloud names
		// the same number `productId` on its wire.
		expect(product.outputs.productId).toBe("1835296153");
		expect(product.outputs.iconImageAssetId).toBe("18280868488");
		expect(product.iconFileHashes).toStrictEqual({ "en-us": ICON_BYTES_SHA256 });
		expect(product.iconFileHashes!["en-us"]).not.toBe(SAMPLE_HASH);
	});

	it("should migrate a product without an icon end-to-end", async ({ expect }) => {
		expect.assertions(4);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(PRODUCT_WITHOUT_ICON_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.products).toStrictEqual({
			"1-coin-pack": {
				name: "Coin Pack",
				description: "Adds 500 coins to the player's wallet.",
				price: 50,
			},
		});

		const state = result.data.statesByEnvironment["production"];
		const product = state!.resources.find((resource) => resource.kind === "developerProduct");
		assert(product !== undefined);

		expect(product.icon).toBeUndefined();
		expect(product.iconFileHashes).toBeUndefined();
		expect(product.outputs.iconImageAssetId).toBeUndefined();
	});

	it("should emit an ambiguous warning for an orphan productIcon resource", async ({
		expect,
	}) => {
		expect.assertions(3);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(ORPHAN_PRODUCT_ICON_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const ambiguous = result.data.warnings.filter((warning) => warning.kind === "ambiguous");

		expect(ambiguous).toHaveLength(1);

		const [warning] = ambiguous;
		assert(warning !== undefined);

		expect(warning.mantlePath).toBe("production.productIcon_1-orphan");
		expect(result.data.summary.ambiguousCount).toBe(1);
	});

	it("should not emit deferred warnings for product or productIcon resources", async ({
		expect,
	}) => {
		expect.assertions(1);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(PRODUCT_WITH_ICON_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const productKindDeferred = result.data.warnings
			.filter((warning) => warning.kind === "deferred")
			.map((warning) => warning.mantlePath.split(".").at(-1))
			.filter((leaf) => leaf !== undefined)
			.filter((leaf) => leaf.startsWith("product"));

		expect(productKindDeferred).toStrictEqual([]);
	});

	it("should factorize products across multi-environment migrations", async ({ expect }) => {
		expect.assertions(3);

		const result = await migrateMantleState({
			configFormat: "typescript",
			primaryEnvironment: "production",
			readFile: fakeReadFile(TWO_ENV_PRODUCT_PRICE_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.products).toStrictEqual({
			"1-gem-pack": {
				name: "Gem Pack",
				description: "Stocks the player up with 1,000 premium gems.",
			},
		});

		expect(result.data.config.environments["development"]!.products).toStrictEqual({
			"1-gem-pack": { price: 50 },
		});

		expect(result.data.config.environments["production"]!.products).toStrictEqual({
			"1-gem-pack": { price: 100 },
		});
	});

	it("should emit a missing-resource warning when a product is absent in a non-primary environment", async ({
		expect,
	}) => {
		expect.assertions(1);

		const result = await migrateMantleState({
			configFormat: "typescript",
			primaryEnvironment: "production",
			readFile: fakeReadFile(TWO_ENV_PRODUCT_MISSING_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.warnings).toContainEqual({
			bedrockPath: "environments.development.products.1-gem-pack",
			kind: "interpretive",
			mantlePath: "development.product_1-gem-pack",
			rule: "factorize-environments/resource-missing-from-env",
		});
	});

	it("should re-throw a readFile rejection whose code is not a string", async ({ expect }) => {
		expect.assertions(1);

		const numeric = Object.assign(new Error("numeric code"), { code: 42 });
		const promise = migrateMantleState({
			configFormat: "typescript",
			readFile: async () => {
				throw numeric;
			},
			stateFilePath: "/tmp/.mantle-state.yml",
		});

		await expect(promise).rejects.toBe(numeric);
	});

	it("should fold a matched place pair into the root config places block", async ({ expect }) => {
		expect.assertions(1);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(SINGLE_ENV_WITH_PLACE_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.places).toStrictEqual({ start: { filePath: "place.rbxl" } });
	});

	it("should put the placeId on the primary environment overlay", async ({ expect }) => {
		expect.assertions(1);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(SINGLE_ENV_WITH_PLACE_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.environments["production"]!.places).toStrictEqual({
			start: { placeId: "17613681043" },
		});
	});

	it("should emit a place ResourceCurrentState carrying the Mantle-recorded place version", async ({
		expect,
	}) => {
		expect.assertions(4);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(SINGLE_ENV_WITH_PLACE_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const state = result.data.statesByEnvironment["production"];
		assert(state !== undefined);

		const placeResource = state.resources.find((resource) => resource.kind === "place");
		assert(placeResource !== undefined);

		expect(placeResource.key).toBe("start");
		expect(placeResource.placeId).toBe("17613681043");
		expect(placeResource.filePath).toBe("place.rbxl");
		expect(placeResource.outputs.versionNumber).toBe(53);
	});

	it("should emit an ambiguous warning prefixed by the environment for an orphan place", async ({
		expect,
	}) => {
		expect.assertions(3);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(ORPHAN_PLACE_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.warnings).toHaveLength(1);

		const [warning] = result.data.warnings;
		assert(warning !== undefined);
		assert(warning.kind === "ambiguous");

		expect(warning.mantlePath).toBe("production.place_orphan");
		expect(result.data.summary.ambiguousCount).toBe(1);
	});

	it("should override filePath on a non-primary overlay when it diverges from the primary", async ({
		expect,
	}) => {
		expect.assertions(3);

		const result = await migrateMantleState({
			configFormat: "typescript",
			primaryEnvironment: "production",
			readFile: fakeReadFile(TWO_ENV_PLACE_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.places!["start"]!.filePath).toBe("place.rbxlx");
		expect(result.data.config.environments["production"]!.places).toStrictEqual({
			start: { placeId: "17613681043" },
		});
		expect(result.data.config.environments["development"]!.places).toStrictEqual({
			start: { filePath: "place.rbxl", placeId: "2222222222" },
		});
	});

	it("should keep each environment's BedrockState place resource truthful to its own values", async ({
		expect,
	}) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			primaryEnvironment: "production",
			readFile: fakeReadFile(TWO_ENV_PLACE_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		const { development, production } = result.data.statesByEnvironment;
		assert(development !== undefined && production !== undefined);

		const developmentPlace = development.resources.find(
			(resource) => resource.kind === "place",
		);
		const productionPlace = production.resources.find((resource) => resource.kind === "place");
		assert(developmentPlace !== undefined && productionPlace !== undefined);

		expect(developmentPlace.placeId).toBe("2222222222");
		expect(productionPlace.placeId).toBe("17613681043");
	});

	it("should omit the root places block when the primary environment has no place resources", async ({
		expect,
	}) => {
		expect.assertions(1);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(SINGLE_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.places).toBeUndefined();
	});

	it("should omit filePath from a non-primary overlay when it matches the primary's filePath", async ({
		expect,
	}) => {
		expect.assertions(1);

		const result = await migrateMantleState({
			configFormat: "typescript",
			primaryEnvironment: "production",
			readFile: fakeReadFile(TWO_ENV_PLACE_SAME_PATH_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.environments["development"]!.places).toStrictEqual({
			start: { placeId: "2222222222" },
		});
	});

	it("should emit a YAML configFileContent when configFormat is yaml", async ({ expect }) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "yaml",
			readFile: fakeReadFile(SINGLE_ENV_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.configFileContent).toContain("universeId: '6031475575'");
		expect(result.data.configFileContent).not.toContain("defineConfig");
	});

	it("should emit one deferred warning per Mantle resource of every reserved kind", async ({
		expect,
	}) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(DEFERRED_KIND_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.warnings).toHaveLength(6);
		expect(new Set(result.data.warnings.map((warning) => warning.kind))).toStrictEqual(
			new Set(["deferred"]),
		);
	});

	it("should reflect the deferred warning count in summary.deferredCount", async ({ expect }) => {
		expect.assertions(1);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(DEFERRED_KIND_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.summary).toStrictEqual({
			ambiguousCount: 0,
			blockedCount: 0,
			deferredCount: 6,
			interpretiveCount: 0,
		});
	});

	it("should root each deferred warning's mantlePath at the environment name", async ({
		expect,
	}) => {
		expect.assertions(1);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(DEFERRED_KIND_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.warnings.map((warning) => warning.mantlePath)).toStrictEqual([
			"production.imageAsset_logo",
			"production.audioAsset_theme",
			"production.assetAlias_logo",
			"production.notification_welcome",
			"production.experienceThumbnail_hero",
			"production.experienceThumbnailOrder_singleton",
		]);
	});

	it("should produce zero config entries for deferred Mantle kinds", async ({ expect }) => {
		expect.assertions(2);

		const result = await migrateMantleState({
			configFormat: "typescript",
			readFile: fakeReadFile(DEFERRED_KIND_YAML),
			stateFilePath: ".mantle-state.yml",
		});

		assert(result.success);

		expect(result.data.config.passes).toBeUndefined();
		expect(result.data.config.products).toBeUndefined();
	});
});
