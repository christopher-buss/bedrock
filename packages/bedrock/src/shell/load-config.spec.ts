import { HAS_LUTE } from "@bedrock-rbx/testing/lute";

import { type } from "arktype";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, normalize } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assert, describe, it, vi } from "vitest";
import type { TestContext } from "vitest";

import { bootstrapDirectoryPrefix } from "./load-config-internal.ts";
import { loadConfig, loadConfigWith, loadProjectAsync } from "./load-config.ts";

// Walking up from a temp file inside the workspace tree finds @bedrock-rbx/core
// via the workspace root's node_modules, regardless of pnpm's hoist decisions.
// node_modules/.cache is the conventional location for tool ephemera and is
// already gitignored.
const LOAD_CONFIG_ENTRY = fileURLToPath(new URL("load-config.ts", import.meta.url));

const WORKSPACE_TEMP_ROOT = join(
	dirname(dirname(dirname(fileURLToPath(import.meta.url)))),
	"node_modules",
	".cache",
);

async function withTemporaryDirectory<T>(run: (directory: string) => Promise<T>): Promise<T> {
	mkdirSync(WORKSPACE_TEMP_ROOT, { recursive: true });
	const directory = mkdtempSync(join(WORKSPACE_TEMP_ROOT, "bedrock-load-config-"));
	try {
		return await run(directory);
	} finally {
		rmSync(directory, { force: true, recursive: true });
	}
}

function createTemporaryDirectory(onTestFinished: TestContext["onTestFinished"]): string {
	mkdirSync(WORKSPACE_TEMP_ROOT, { recursive: true });
	const directory = mkdtempSync(join(WORKSPACE_TEMP_ROOT, "bedrock-load-config-"));

	onTestFinished(() => {
		rmSync(directory, { force: true, recursive: true });
	});

	return directory;
}

/**
 * Writes a config fixture that c12 loads through Node, outside Vite. Keep it
 * free of runtime workspace imports such as `@bedrock-rbx/core`: the native
 * copy of the workspace source corrupts the merged coverage.
 * @param directory - Folder to write `bedrock.config.ts` into.
 * @param lines - Source lines of the fixture.
 */
function writeFixtureConfig(directory: string, lines: ReadonlyArray<string>): void {
	writeFileSync(join(directory, "bedrock.config.ts"), lines.join("\n"));
}

function readBootstrapDirectories(): Array<string> {
	const selfPrefix = bootstrapDirectoryPrefix(process.pid);
	return readdirSync(tmpdir()).filter((entry) => entry.startsWith(selfPrefix));
}

async function expectParseFailed(
	{ expect, onTestFinished }: Pick<TestContext, "expect" | "onTestFinished">,
	{ contents, filename }: { contents: string; filename: string },
): Promise<void> {
	const cwd = createTemporaryDirectory(onTestFinished);
	writeFileSync(join(cwd, filename), contents);
	writeFileSync(join(cwd, "_decoy.txt"), "unrelated");

	const result = await loadConfig({ cwd });

	assert(!result.success);
	assert(result.err.kind === "parseFailed");

	expect(result.err.kind).toBe("parseFailed");
	expect(result.err.sourceFile).toBe(join(cwd, filename));
	expect(result.err.message.length).toBeGreaterThan(0);
}

describe(loadConfig, () => {
	describe.for([
		[
			"bedrock.config.ts",
			'export default { environments: { production: {} }, products: { "gem-pack": { name: "Gems", description: "Gems", isManagedPricingEnabled: true } } };',
		],
		[
			"bedrock.config.json",
			'{ "environments": { "production": {} }, "products": { "gem-pack": { "name": "Gems", "description": "Gems", "isManagedPricingEnabled": true } } }',
		],
		[
			"bedrock.config.yaml",
			"environments:\n  production: {}\nproducts:\n  gem-pack:\n    name: Gems\n    description: Gems\n    isManagedPricingEnabled: true\n",
		],
		[
			"bedrock.config.luau",
			'return { environments = { production = {} }, products = { ["gem-pack"] = { name = "Gems", description = "Gems", isManagedPricingEnabled = true } } }',
		],
	] as const)("managed pricing in %s", ([filename, contents]) => {
		it.skipIf(filename.endsWith(".luau") && !HAS_LUTE)(
			"should reject enabled managed pricing without a price",
			async ({ expect, onTestFinished }) => {
				expect.assertions(2);

				const cwd = createTemporaryDirectory(onTestFinished);
				writeFileSync(join(cwd, filename), contents);
				const result = await loadConfig({ cwd });
				assert(!result.success && result.err.kind === "validationFailed");

				expect(result.err.issues[0]!.message).toBe(
					"products.gem-pack has managed pricing enabled without a price. Set a price or turn managed pricing off.",
				);
				expect(result.err.sourceFile).toEndWith(filename);
			},
		);
	});

	// The only fixture that imports @bedrock-rbx/core. It runs in a child
	// process: an in-process native import would load the core and ocale
	// source outside Vite and corrupt the merged coverage.
	it.for([
		["Bun", "bun", ["--conditions", "source", "-e"]],
		["Node", process.execPath, ["--conditions", "source", "--input-type=module", "-e"]],
	] as const)(
		"should load a TypeScript config file declared with defineConfig under %s",
		async ([, runtime, flags], { expect, onTestFinished }) => {
			expect.assertions(2);

			const cwd = createTemporaryDirectory(onTestFinished);

			writeFixtureConfig(cwd, [
				"import { defineConfig } from '@bedrock-rbx/core';",
				"export default defineConfig({",
				"  environments: { production: {} },",
				"  passes: {",
				"    'vip-pass': {",
				"      description: 'Grants VIP perks.',",
				"      icon: { 'en-us': 'assets/vip-icon.png' },",
				"      name: 'VIP Pass',",
				"      price: 500,",
				"    },",
				"  },",
				"});",
			]);

			const script = [
				`const { loadConfig } = await import(${JSON.stringify(pathToFileURL(LOAD_CONFIG_ENTRY).href)});`,
				`const result = await loadConfig({ cwd: ${JSON.stringify(cwd)} });`,
				"console.log(result.success ? result.data.passes['vip-pass'].name : JSON.stringify(result));",
			].join("\n");
			const child = spawnSync(runtime, [...flags, script], {
				encoding: "utf8",
				timeout: 30_000,
			});

			expect({ status: child.status, stderr: child.stderr }).toMatchObject({ status: 0 });
			expect(child.stdout.trim()).toBe("VIP Pass");
		},
	);

	it("should load a TypeScript config exported as a synchronous function", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default (() => ({",
			"  environments: { production: {} },",
			"  passes: {",
			"    'vip-pass': {",
			"      description: 'Grants VIP perks.',",
			"      icon: { 'en-us': 'assets/vip-icon.png' },",
			"      name: 'VIP Pass',",
			"      price: 500,",
			"    },",
			"  },",
			"}));",
		]);

		const result = await loadConfig({ cwd });

		assert(result.success);

		expect(result.data.passes!["vip-pass"]!.name).toBe("VIP Pass");
	});

	it("should load a TypeScript config exported as an asynchronous function", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default (async () => ({",
			"  environments: { production: {} },",
			"  passes: {",
			"    'vip-pass': {",
			"      description: 'Grants VIP perks.',",
			"      icon: { 'en-us': 'assets/vip-icon.png' },",
			"      name: 'VIP Pass (async)',",
			"      price: 750,",
			"    },",
			"  },",
			"}));",
		]);

		const result = await loadConfig({ cwd });

		assert(result.success);

		expect(result.data.passes!["vip-pass"]!.name).toBe("VIP Pass (async)");
	});

	it("should return a configFunctionFailed error when a synchronous config function throws", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const cwd = createTemporaryDirectory(onTestFinished);

		writeFixtureConfig(cwd, [
			"export default (() => {",
			"  throw new Error('sync boom');",
			"});",
		]);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "configFunctionFailed");

		expect(result.err.kind).toBe("configFunctionFailed");
		expect(result.err.sourceFile).toMatch(/[/\\].+[/\\]bedrock\.config\.ts$/);
		expect(result.err.message).toBe("sync boom");
	});

	it("should carry a config function throw's cause chain into the failure message", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default (() => {",
			"  throw new Error('outer boom', { cause: new Error('inner cause') });",
			"});",
		]);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "configFunctionFailed");

		expect(result.err.kind).toBe("configFunctionFailed");
		expect(result.err.message).toBe("outer boom; caused by: inner cause");
	});

	it("should return a configFunctionFailed error when an asynchronous config function rejects", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default (async () => {",
			"  throw new Error('async boom');",
			"});",
		]);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "configFunctionFailed");

		expect(result.err.kind).toBe("configFunctionFailed");
		expect(result.err.sourceFile).toMatch(/[/\\].+[/\\]bedrock\.config\.ts$/);
		expect(result.err.message).toBe("async boom");
	});

	it("should surface a non-Error throw from a config function as parseFailed", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, ["export default (() => {", "  throw 'bare string boom';", "});"]);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "parseFailed");

		expect(result.err.kind).toBe("parseFailed");
		expect(result.err.message).toContain("bare string boom");
	});

	it("should return a fileNotFound error when no config file is present", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "fileNotFound");

		expect(result.err.kind).toBe("fileNotFound");
		expect(result.err.searchedFrom).toBe(cwd);
	});

	it("should load the config file at the path given via configFile", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFileSync(
			join(cwd, "bedrock.staging.config.yaml"),
			[
				"environments:",
				"  staging: {}",
				"passes:",
				"  staging-pass:",
				"    description: Staging perks.",
				"    icon:",
				"      en-us: assets/staging.png",
				"    name: Staging Pass",
				"    price: 100",
				"",
			].join("\n"),
		);

		const result = await loadConfig({ configFile: "bedrock.staging.config.yaml", cwd });

		assert(result.success);

		expect(result.data.passes!["staging-pass"]!.name).toBe("Staging Pass");
	});

	it("should resolve a relative configFile against cwd and not search alternate extensions", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFileSync(
			join(cwd, "bedrock.staging.config.ts"),
			["export default ({ passes: {} });"].join("\n"),
		);

		const result = await loadConfig({ configFile: "bedrock.staging.config", cwd });

		assert(!result.success);
		assert(result.err.kind === "fileNotFound");

		expect(result.err.kind).toBe("fileNotFound");
		expect(result.err.searchedFrom).toBe(cwd);
	});

	it("should accept an absolute configFile path", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		const absolutePath = join(cwd, "elsewhere.config.ts");
		writeFileSync(
			absolutePath,
			[
				"export default ({",
				"  environments: { production: {} },",
				"  passes: {",
				"    'absolute-pass': {",
				"      description: 'Loaded by absolute path.',",
				"      icon: { 'en-us': 'assets/abs.png' },",
				"      name: 'Absolute Pass',",
				"      price: 200,",
				"    },",
				"  },",
				"});",
			].join("\n"),
		);

		const result = await loadConfig({ configFile: absolutePath });

		assert(result.success);

		expect(result.data.passes!["absolute-pass"]!.name).toBe("Absolute Pass");
	});

	it("should return a validationFailed error attributed to the config file when content is invalid", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  passes: {",
			"    'vip-pass': {",
			"      description: 'Bad price.',",
			"      icon: { 'en-us': 'assets/vip.png' },",
			"      name: 'VIP',",
			"      price: 'oops',",
			"    },",
			"  },",
			"};",
		]);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "validationFailed");

		expect(result.err.sourceFile).toMatch(/bedrock\.config\.ts$/);
		expect(result.err.issues[0]!.path).toStrictEqual(["passes", "vip-pass", "price"]);
	});

	it("should return a parseFailed error when a YAML config file is malformed", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		await expectParseFailed(
			{ expect, onTestFinished },
			{
				contents: [
					"passes:",
					"  vip-pass:",
					'    name: "VIP Pass',
					"    price: 500",
					"",
				].join("\n"),
				filename: "bedrock.config.yaml",
			},
		);
	});

	it("should return a parseFailed error when a JSON config file is malformed", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		await expectParseFailed(
			{ expect, onTestFinished },
			{
				contents: '{ "passes": { "vip-pass": { "name": "VIP Pass", } } }\n',
				filename: "bedrock.config.json",
			},
		);
	});

	it.skipIf(!HAS_LUTE)(
		"should load a Luau config file via Lute",
		async ({ expect, onTestFinished }) => {
			expect.assertions(1);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFileSync(
				join(cwd, "bedrock.config.luau"),
				[
					"return {",
					"  environments = { production = {} },",
					"  passes = {",
					"    ['vip-pass'] = {",
					"      description = 'Grants VIP perks.',",
					"      icon = { ['en-us'] = 'assets/vip-icon.png' },",
					"      name = 'VIP Pass',",
					"      price = 500,",
					"    },",
					"  },",
					"}",
					"",
				].join("\n"),
			);

			const result = await loadConfig({ cwd });

			assert(result.success);

			expect(result.data.passes!["vip-pass"]!.name).toBe("VIP Pass");
		},
	);

	it.skipIf(!HAS_LUTE)(
		"should return a parseFailed error attributed to the file when a Luau config returns a non-serializable value",
		async ({ expect, onTestFinished }) => {
			expect.assertions(3);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFileSync(
				join(cwd, "bedrock.config.luau"),
				[
					"return {",
					"  -- Function-valued field cannot be JSON-encoded; bootstrap must fail loudly.",
					"  computed = function() return 42 end,",
					"}",
					"",
				].join("\n"),
			);

			const result = await loadConfig({ cwd });

			assert(!result.success);
			assert(result.err.kind === "parseFailed");

			expect(result.err.sourceFile).toBe(join(cwd, "bedrock.config.luau"));
			expect(result.err.message).toContain("Unknown value");
			expect(result.err.message).not.toContain("__BEDROCK_LUAU_");
		},
	);

	it("should return a luauRuntimeMissing error when no lute binary is reachable", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFileSync(join(cwd, "bedrock.config.luau"), ["return { passes = {} }", ""].join("\n"));

		vi.stubEnv("BEDROCK_LUTE_PATH", "/nonexistent/path/to/lute-binary-xyz");
		onTestFinished(() => {
			vi.unstubAllEnvs();
		});

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "luauRuntimeMissing");

		expect(result.err.kind).toBe("luauRuntimeMissing");
		expect(result.err.sourceFile).toBe(join(cwd, "bedrock.config.luau"));
		expect(result.err.hint).toContain("BEDROCK_LUTE_PATH");
	});

	it.skipIf(!HAS_LUTE)(
		"should layer a Luau base config when the main TypeScript config extends it",
		async ({ expect, onTestFinished }) => {
			expect.assertions(2);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFileSync(
				join(cwd, "base.luau"),
				[
					"return {",
					"  passes = {",
					"    ['vip-pass'] = {",
					"      description = 'Grants VIP perks.',",
					"      icon = { ['en-us'] = 'assets/vip-icon.png' },",
					"      name = 'VIP Pass',",
					"      price = 500,",
					"    },",
					"  },",
					"}",
					"",
				].join("\n"),
			);
			writeFixtureConfig(cwd, [
				"export default {",
				"  extends: './base.luau',",
				"  environments: { production: {} },",
				"  passes: {",
				"    'gold-pass': {",
				"      description: 'Gold tier perks.',",
				"      icon: { 'en-us': 'assets/gold-icon.png' },",
				"      name: 'Gold Pass',",
				"      price: 1000,",
				"    },",
				"  },",
				"};",
			]);

			const result = await loadConfig({ cwd });

			assert(result.success);

			expect(result.data.passes!["vip-pass"]!.name).toBe("VIP Pass");
			expect(result.data.passes!["gold-pass"]!.name).toBe("Gold Pass");
		},
	);

	it.skipIf(!HAS_LUTE)(
		"should defer to a TypeScript sibling when both bedrock.config.ts and bedrock.config.luau exist",
		async ({ expect, onTestFinished }) => {
			expect.assertions(1);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFixtureConfig(cwd, [
				"export default {",
				"  environments: { production: {} },",
				"  passes: {",
				"    'vip-pass': {",
				"      description: 'TS wins.',",
				"      icon: { 'en-us': 'assets/vip-icon.png' },",
				"      name: 'TS Pass',",
				"      price: 500,",
				"    },",
				"  },",
				"};",
			]);
			writeFileSync(
				join(cwd, "bedrock.config.luau"),
				[
					"return {",
					"  passes = {",
					"    ['vip-pass'] = {",
					"      description = 'Luau loses.',",
					"      icon = { ['en-us'] = 'assets/vip-icon.png' },",
					"      name = 'Luau Pass',",
					"      price = 500,",
					"    },",
					"  },",
					"}",
					"",
				].join("\n"),
			);

			const result = await loadConfig({ cwd });

			assert(result.success);

			expect(result.data.passes!["vip-pass"]!.name).toBe("TS Pass");
		},
	);

	it.skipIf(!HAS_LUTE)(
		"should evaluate a Luau file when configFile names it explicitly",
		async ({ expect, onTestFinished }) => {
			expect.assertions(1);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFileSync(
				join(cwd, "bedrock.staging.config.luau"),
				[
					"return {",
					"  environments = { staging = {} },",
					"  passes = {",
					"    ['vip-pass'] = {",
					"      description = 'Staging perks.',",
					"      icon = { ['en-us'] = 'assets/staging.png' },",
					"      name = 'Staging Pass',",
					"      price = 100,",
					"    },",
					"  },",
					"}",
					"",
				].join("\n"),
			);

			const result = await loadConfig({
				configFile: "bedrock.staging.config.luau",
				cwd,
			});

			assert(result.success);

			expect(result.data.passes!["vip-pass"]!.name).toBe("Staging Pass");
		},
	);

	it.skipIf(!HAS_LUTE)(
		"should reject a Luau config that returns a non-table value",
		async ({ expect }) => {
			expect.assertions(2);

			const { cwd, result } = await withTemporaryDirectory(async (directory) => {
				writeFileSync(join(directory, "bedrock.config.luau"), "return 42\n");
				return { cwd: directory, result: await loadConfig({ cwd: directory }) };
			});

			assert(!result.success);
			assert(result.err.kind === "parseFailed");

			expect(result.err.sourceFile).toBe(join(cwd, "bedrock.config.luau"));
			expect(result.err.message).toContain("table at the root");
		},
	);

	it.skipIf(!HAS_LUTE)(
		"should fall back to the PATH lute when BEDROCK_LUTE_PATH is set to an empty string",
		async ({ expect, onTestFinished }) => {
			expect.assertions(1);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFileSync(
				join(cwd, "bedrock.config.luau"),
				["return { environments = { production = {} }, passes = {} }", ""].join("\n"),
			);

			vi.stubEnv("BEDROCK_LUTE_PATH", "");
			onTestFinished(() => {
				vi.unstubAllEnvs();
			});

			const result = await loadConfig({ cwd });

			// An empty override must be treated as "not set" so the loader
			// falls through to `lute` on PATH; gating on `length > 0` is what
			// makes that fallback observable.
			expect(result.success).toBeTrue();
		},
	);

	// Not gated on HAS_LUTE: the cleanup runs in `finally` whether lute spawns
	// successfully or fails with ENOENT, so the test exercises the same
	// behaviour either way.
	it("should remove the bootstrap temp directory after evaluating a Luau config", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFileSync(join(cwd, "bedrock.config.luau"), ["return { passes = {} }", ""].join("\n"));

		const before = new Set(readBootstrapDirectories());

		await loadConfig({ cwd });

		const after = readBootstrapDirectories();
		const leaked = after.filter((entry) => !before.has(entry));

		expect(leaked).toStrictEqual([]);
	});

	it("should surface a parseFailed error when the Luau evaluator returns evaluationFailed", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const cwd = createTemporaryDirectory(onTestFinished);
		const luauPath = join(cwd, "bedrock.config.luau");
		writeFileSync(luauPath, ["return { passes = {} }", ""].join("\n"));

		async function evaluator(): Promise<
			Awaited<ReturnType<Parameters<typeof loadConfigWith>[0]["evaluator"]>>
		> {
			return {
				err: { kind: "evaluationFailed", message: "evaluator timed out" },
				success: false,
			};
		}

		const result = await loadConfigWith({ evaluator, importModule: unusedImporter }, { cwd });

		assert(!result.success);
		assert(result.err.kind === "parseFailed");

		expect(result.err.kind).toBe("parseFailed");
		expect(result.err.message).toBe("evaluator timed out");
		expect(result.err.sourceFile).toBe(luauPath);
	});

	it.skipIf(!HAS_LUTE)(
		"should surface a non-ENOENT spawn failure as parseFailed rather than luauRuntimeMissing",
		async ({ expect, onTestFinished }) => {
			expect.assertions(1);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFileSync(
				join(cwd, "bedrock.config.luau"),
				["return { passes = {} }", ""].join("\n"),
			);

			// Runtime binary exists, then exits non-zero for Lute args.
			vi.stubEnv("BEDROCK_LUTE_PATH", process.execPath);
			onTestFinished(() => {
				vi.unstubAllEnvs();
			});

			const result = await loadConfig({ cwd });

			assert(!result.success);

			expect(result.err.kind).toBe("parseFailed");
		},
	);

	it.skipIf(!HAS_LUTE)(
		"should layer extends from a Luau configFile when it references another Luau file",
		async ({ expect, onTestFinished }) => {
			expect.assertions(2);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFileSync(
				join(cwd, "base.luau"),
				[
					"return {",
					"  passes = {",
					"    ['vip-pass'] = {",
					"      description = 'VIP perks.',",
					"      icon = { ['en-us'] = 'assets/vip.png' },",
					"      name = 'VIP Pass',",
					"      price = 500,",
					"    },",
					"  },",
					"}",
					"",
				].join("\n"),
			);
			writeFileSync(
				join(cwd, "bedrock.staging.config.luau"),
				[
					"return {",
					"  extends = './base.luau',",
					"  environments = { staging = {} },",
					"  passes = {",
					"    ['gold-pass'] = {",
					"      description = 'Gold tier perks.',",
					"      icon = { ['en-us'] = 'assets/gold.png' },",
					"      name = 'Gold Pass',",
					"      price = 1000,",
					"    },",
					"  },",
					"}",
					"",
				].join("\n"),
			);

			const result = await loadConfig({
				configFile: "bedrock.staging.config.luau",
				cwd,
			});

			assert(result.success);

			expect(result.data.passes!["vip-pass"]!.name).toBe("VIP Pass");
			expect(result.data.passes!["gold-pass"]!.name).toBe("Gold Pass");
		},
	);

	it.skipIf(!HAS_LUTE)(
		"should defer a non-Luau extends to c12 while a Luau config sits beside it",
		async ({ expect, onTestFinished }) => {
			expect.assertions(2);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFileSync(
				join(cwd, "base.ts"),
				[
					"export default {",
					"  passes: {",
					"    'vip-pass': {",
					"      description: 'VIP perks.',",
					"      icon: { 'en-us': 'assets/vip.png' },",
					"      name: 'VIP Pass',",
					"      price: 500,",
					"    },",
					"  },",
					"};",
				].join("\n"),
			);
			writeFileSync(
				join(cwd, "bedrock.config.luau"),
				[
					"return {",
					"  extends = './base.ts',",
					"  environments = { production = {} },",
					"  passes = {",
					"    ['gold-pass'] = {",
					"      description = 'Gold tier perks.',",
					"      icon = { ['en-us'] = 'assets/gold.png' },",
					"      name = 'Gold Pass',",
					"      price = 1000,",
					"    },",
					"  },",
					"}",
					"",
				].join("\n"),
			);

			const result = await loadConfig({ cwd });

			assert(result.success);

			expect(result.data.passes!["vip-pass"]!.name).toBe("VIP Pass");
			expect(result.data.passes!["gold-pass"]!.name).toBe("Gold Pass");
		},
	);

	it("should discover bedrock.config.ts inside .bedrock/ when the project root has no config", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		const bedrockDirectory = join(cwd, ".bedrock");
		mkdirSync(bedrockDirectory, { recursive: true });
		writeFileSync(
			join(bedrockDirectory, "bedrock.config.ts"),
			[
				"export default ({",
				"  environments: { production: {} },",
				"  passes: {",
				"    'vip-pass': {",
				"      description: 'Loaded from .bedrock dir.',",
				"      icon: { 'en-us': 'assets/vip-icon.png' },",
				"      name: 'Nested Pass',",
				"      price: 500,",
				"    },",
				"  },",
				"});",
			].join("\n"),
		);

		const result = await loadConfig({ cwd });

		assert(result.success);

		expect(result.data.passes!["vip-pass"]!.name).toBe("Nested Pass");
	});

	it.skipIf(!HAS_LUTE)(
		"should discover bedrock.config.luau inside .bedrock/ when the project root has no config",
		async ({ expect, onTestFinished }) => {
			expect.assertions(1);

			const cwd = createTemporaryDirectory(onTestFinished);
			const bedrockDirectory = join(cwd, ".bedrock");
			mkdirSync(bedrockDirectory, { recursive: true });
			writeFileSync(
				join(bedrockDirectory, "bedrock.config.luau"),
				[
					"return {",
					"  environments = { production = {} },",
					"  passes = {",
					"    ['vip-pass'] = {",
					"      description = 'Loaded from .bedrock dir.',",
					"      icon = { ['en-us'] = 'assets/vip-icon.png' },",
					"      name = 'Nested Luau Pass',",
					"      price = 500,",
					"    },",
					"  },",
					"}",
					"",
				].join("\n"),
			);

			const result = await loadConfig({ cwd });

			assert(result.success);

			expect(result.data.passes!["vip-pass"]!.name).toBe("Nested Luau Pass");
		},
	);

	it("should prefer the root bedrock.config.* over .bedrock/ when both exist", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		const bedrockDirectory = join(cwd, ".bedrock");
		mkdirSync(bedrockDirectory, { recursive: true });
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  passes: {",
			"    'vip-pass': {",
			"      description: 'Root wins.',",
			"      icon: { 'en-us': 'assets/vip-icon.png' },",
			"      name: 'Root Pass',",
			"      price: 500,",
			"    },",
			"  },",
			"};",
		]);
		writeFileSync(
			join(bedrockDirectory, "bedrock.config.ts"),
			[
				"export default {",
				"  environments: { production: {} },",
				"  passes: {",
				"    'vip-pass': {",
				"      description: 'Nested loses.',",
				"      icon: { 'en-us': 'assets/vip-icon.png' },",
				"      name: 'Nested Pass',",
				"      price: 500,",
				"    },",
				"  },",
				"};",
			].join("\n"),
		);

		const result = await loadConfig({ cwd });

		assert(result.success);

		expect(result.data.passes!["vip-pass"]!.name).toBe("Root Pass");
	});

	it("should attribute a parseFailed error to the .bedrock/ config file when that is the only source", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const cwd = createTemporaryDirectory(onTestFinished);
		const bedrockDirectory = join(cwd, ".bedrock");
		mkdirSync(bedrockDirectory, { recursive: true });
		const malformedPath = join(bedrockDirectory, "bedrock.config.yaml");
		writeFileSync(
			malformedPath,
			["passes:", "  vip-pass:", '    name: "VIP Pass', "    price: 500", ""].join("\n"),
		);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "parseFailed");

		expect(result.err.kind).toBe("parseFailed");
		expect(result.err.sourceFile).toBe(malformedPath);
		expect(result.err.message.length).toBeGreaterThan(0);
	});

	it("should return a fresh copy on each call so mutation does not leak between invocations", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  passes: {",
			"    'vip-pass': {",
			"      description: 'd',",
			"      icon: { 'en-us': 'p' },",
			"      name: 'VIP',",
			"      price: 500,",
			"    },",
			"  },",
			"};",
		]);

		const first = await loadConfig({ cwd });
		assert(first.success);
		first.data.passes!["vip-pass"]!.price = 9999;

		const second = await loadConfig({ cwd });
		assert(second.success);

		expect(second.data.passes!["vip-pass"]!.price).toBe(500);
	});
});

type FakeEvaluator = Parameters<typeof loadConfigWith>[0]["evaluator"];

type ImportResult = Awaited<ReturnType<Parameters<typeof loadConfigWith>[0]["importModule"]>>;

async function unusedEvaluator(): Promise<Awaited<ReturnType<FakeEvaluator>>> {
	return { err: { kind: "evaluationFailed", message: "evaluator not used" }, success: false };
}

async function failToResolve(specifier: string): Promise<ImportResult> {
	return {
		err: { kind: "resolutionFailed", message: `Cannot find package '${specifier}'` },
		success: false,
	};
}

async function unusedImporter(specifier: string): Promise<ImportResult> {
	throw new Error(`importer must not run, but was asked for '${specifier}'`);
}

/**
 * A builder the config-loading tests never call: they observe what a plugin
 * makes valid, not what its adapter does.
 *
 * @returns A refusal, so nothing downstream can mistake it for an adapter.
 */
function unusedBuilder(): { err: { reason: string }; success: false } {
	return { err: { reason: "unused in config-loading tests" }, success: false };
}

const INLINE_S3_PLUGIN_DECLARATION = [
	"import { type } from 'arktype';",
	"const plugin = {",
	"  name: '@example/state-s3',",
	"  stateBackends: [",
	"    {",
	"      name: 's3',",
	"      createPort: () => ({ err: { reason: 'unused' }, success: false }),",
	"      schema: type({ bucket: 'string > 0' }),",
	"    },",
	"  ],",
	"};",
] as const;

const INLINE_S3_PLUGIN_CONFIG = [
	...INLINE_S3_PLUGIN_DECLARATION,
	"export default {",
	"  environments: { production: {} },",
	"  plugins: [plugin],",
	"  state: { backend: 's3', bucket: 'my-bucket' },",
	"};",
] as const;

async function importS3Plugin(): Promise<ImportResult> {
	return {
		data: {
			default: {
				name: "@example/state-s3",
				stateBackends: [
					{
						name: "s3",
						createPort: unusedBuilder,
						schema: type({ "bucket": "string > 0", "region?": "string" }),
					},
				],
			},
		},
		success: true,
	};
}

describe(loadConfigWith, () => {
	it("should import every specifier listed under plugins", async ({ expect, onTestFinished }) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  plugins: ['@example/first', '@example/second'],",
			"};",
		]);

		const imported: Array<string> = [];
		async function importModule(specifier: string): Promise<ImportResult> {
			imported.push(specifier);
			return { data: { default: { name: specifier } }, success: true };
		}

		const result = await loadConfigWith({ evaluator: unusedEvaluator, importModule }, { cwd });

		expect(result.success).toBeTrue();
		expect(imported).toStrictEqual(["@example/first", "@example/second"]);
	});

	it("should fail the load when a plugin specifier cannot be resolved", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  plugins: ['@example/missing'],",
			"};",
		]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: failToResolve },
			{ cwd },
		);

		assert(!result.success);
		assert(result.err.kind === "pluginLoadFailed");

		expect(result.err.specifier).toBe("@example/missing");
		expect(result.err.reason).toBe("notInstalled");
		expect(result.err.message).toBe("Cannot find package '@example/missing'");
	});

	it("should distinguish a plugin that throws while loading from one that is not installed", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  plugins: ['@example/broken'],",
			"};",
		]);

		async function importModule(): Promise<ImportResult> {
			return {
				err: { kind: "evaluationFailed", message: "missing AWS_REGION" },
				success: false,
			};
		}

		const result = await loadConfigWith({ evaluator: unusedEvaluator, importModule }, { cwd });

		assert(!result.success);
		assert(result.err.kind === "pluginLoadFailed");

		expect(result.err.specifier).toBe("@example/broken");
		expect(result.err.reason).toBe("importThrew");
		expect(result.err.message).toBe("missing AWS_REGION");
	});

	it.for([
		["no default export", { register: (): undefined => undefined }],
		["a default export that is not an object", { default: "s3" }],
	] as const)(
		"should fail the load when a plugin module has %s",
		async ([, pluginModule], { expect, onTestFinished }) => {
			expect.assertions(3);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFixtureConfig(cwd, [
				"export default {",
				"  environments: { production: {} },",
				"  plugins: ['@example/not-a-plugin'],",
				"};",
			]);

			async function importModule(): Promise<ImportResult> {
				return { data: pluginModule, success: true };
			}

			const result = await loadConfigWith(
				{ evaluator: unusedEvaluator, importModule },
				{ cwd },
			);

			assert(!result.success);
			assert(result.err.kind === "pluginLoadFailed");

			expect(result.err.specifier).toBe("@example/not-a-plugin");
			expect(result.err.reason).toBe("invalidExport");
			expect(result.err.message).toBe("expected a default-exported plugin object");
		},
	);

	it.for([
		["no name", {}],
		["an empty name", { name: "" }],
		["a name that is not a string", { name: 42 }],
	] as const)(
		"should fail the load when a plugin declares %s",
		async ([, pluginModule], { expect, onTestFinished }) => {
			expect.assertions(3);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFixtureConfig(cwd, [
				"export default {",
				"  environments: { production: {} },",
				"  plugins: ['@example/nameless'],",
				"};",
			]);

			async function importModule(): Promise<ImportResult> {
				return { data: { default: pluginModule }, success: true };
			}

			const result = await loadConfigWith(
				{ evaluator: unusedEvaluator, importModule },
				{ cwd },
			);

			assert(!result.success);
			assert(result.err.kind === "pluginLoadFailed");

			expect(result.err.specifier).toBe("@example/nameless");
			expect(result.err.reason).toBe("invalidExport");
			expect(result.err.message).toBe("expected the plugin to name itself");
		},
	);

	it("should report a failed plugin import rather than the config's own validation issues", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, ["export default { plugins: ['@example/missing'] };"]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: failToResolve },
			{ cwd },
		);

		assert(!result.success);

		expect(result.err.kind).toBe("pluginLoadFailed");
	});

	it("should resolve plugin specifiers from the directory holding the config file", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		const bedrockDirectory = join(cwd, ".bedrock");
		mkdirSync(bedrockDirectory, { recursive: true });
		writeFileSync(
			join(bedrockDirectory, "bedrock.config.ts"),
			[
				"export default {",
				"  environments: { production: {} },",
				"  plugins: ['./tools/local-plugin.mjs'],",
				"};",
			].join("\n"),
		);

		const seen: Array<string> = [];
		async function importModule(
			specifier: string,
			fromDirectory: string,
		): Promise<ImportResult> {
			seen.push(realpathSync(fromDirectory));
			return { data: { default: { name: specifier } }, success: true };
		}

		await loadConfigWith({ evaluator: unusedEvaluator, importModule }, { cwd });

		expect(seen).toStrictEqual([realpathSync(bedrockDirectory)]);
	});

	it("should import nothing and report a validation issue when plugins is not a list of specifiers", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  plugins: ['@example/first', 42],",
			"};",
		]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: unusedImporter },
			{ cwd },
		);

		assert(!result.success);
		assert(result.err.kind === "validationFailed");

		expect(result.err.kind).toBe("validationFailed");
		expect(result.err.issues[0]!.path).toStrictEqual(["plugins", "1"]);
	});

	it("should validate the state keys the loaded plugin's backend declared", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  plugins: ['@example/state-s3'],",
			"  state: { backend: 's3', bucket: 'my-bucket', region: 'eu-west-2' },",
			"};",
		]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: importS3Plugin },
			{ cwd },
		);

		expect(result.success).toBeTrue();
	});

	it("should reject a state key the loaded plugin's backend did not declare", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  plugins: ['@example/state-s3'],",
			"  state: { backend: 's3', bucket: 'my-bucket', endpoint: 'https://example.invalid' },",
			"};",
		]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: importS3Plugin },
			{ cwd },
		);

		assert(!result.success);
		assert(result.err.kind === "validationFailed");

		expect(result.err.issues[0]!.path).toStrictEqual(["state", "endpoint"]);
	});

	it("should attribute an invalid value for a plugin's own state key to that field", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  plugins: ['@example/state-s3'],",
			"  state: { backend: 's3', bucket: '' },",
			"};",
		]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: importS3Plugin },
			{ cwd },
		);

		assert(!result.success);
		assert(result.err.kind === "validationFailed");

		expect(result.err.issues[0]!.path).toStrictEqual(["state", "bucket"]);
	});

	it("should fail the load when two plugins claim one backend name", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  plugins: ['@example/state-s3', '@other/state-s3'],",
			"};",
		]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: importS3Plugin },
			{ cwd },
		);

		assert(!result.success);
		assert(result.err.kind === "stateBackendConflict");

		expect(result.err.backend).toBe("s3");
		expect(result.err.specifiers).toStrictEqual(["@example/state-s3", "@other/state-s3"]);
	});

	it("should fail the load when a plugin claims a builtin backend name", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  plugins: ['@example/state-gist'],",
			"};",
		]);

		async function importModule(): Promise<ImportResult> {
			return {
				data: {
					default: {
						name: "@example/state-gist",
						stateBackends: [
							{
								name: "gist",
								createPort: unusedBuilder,
								schema: type({ gistId: "string" }),
							},
						],
					},
				},
				success: true,
			};
		}

		const result = await loadConfigWith({ evaluator: unusedEvaluator, importModule }, { cwd });

		assert(!result.success);
		assert(result.err.kind === "stateBackendConflict");

		expect(result.err.backend).toBe("gist");
		expect(result.err.specifiers).toStrictEqual(["@bedrock-rbx/core", "@example/state-gist"]);
	});

	it.for([
		["stateBackends is not a list", { stateBackends: {} }],
		["a declaration is not an object", { stateBackends: ["s3"] }],
		["a declaration has no name", { stateBackends: [{ schema: type("object") }] }],
		["a declaration has no schema", { stateBackends: [{ name: "s3" }] }],
		[
			"a declaration has no builder",
			{ stateBackends: [{ name: "s3", schema: type("object") }] },
		],
		[
			"a declaration's builder is not a function",
			{ stateBackends: [{ name: "s3", createPort: "nope", schema: type("object") }] },
		],
		[
			"a declaration names the empty string",
			{ stateBackends: [{ name: "", createPort: unusedBuilder, schema: type("object") }] },
		],
		[
			"a declaration's schema is an ordinary function",
			{
				stateBackends: [
					{ name: "s3", createPort: unusedBuilder, schema: (): undefined => undefined },
				],
			},
		],
		[
			"a declaration's schema is an arktype schema over a non-object",
			{ stateBackends: [{ name: "s3", createPort: unusedBuilder, schema: type("string") }] },
		],
		[
			"a declaration's schema is a bare definition rather than an arktype schema",
			{
				stateBackends: [
					{ name: "s3", createPort: unusedBuilder, schema: { bucket: "string" } },
				],
			},
		],
		[
			"only some declarations are well-formed",
			{
				stateBackends: [
					{ name: "s3", createPort: unusedBuilder, schema: type("object") },
					"nope",
				],
			},
		],
	] as const)(
		"should fail the load when a plugin declares backends where %s",
		async ([, pluginModule], { expect, onTestFinished }) => {
			expect.assertions(2);

			const cwd = createTemporaryDirectory(onTestFinished);
			writeFixtureConfig(cwd, [
				"export default {",
				"  environments: { production: {} },",
				"  plugins: ['@example/malformed'],",
				"};",
			]);

			async function importModule(): Promise<ImportResult> {
				return {
					data: { default: { name: "@example/malformed", ...pluginModule } },
					success: true,
				};
			}

			const result = await loadConfigWith(
				{ evaluator: unusedEvaluator, importModule },
				{ cwd },
			);

			assert(!result.success);
			assert(result.err.kind === "pluginLoadFailed");

			expect(result.err.reason).toBe("invalidExport");
			expect(result.err.message).toBe(
				"expected stateBackends to be a list of { name, schema, createPort } " +
					"declarations, where schema is an arktype object schema and createPort " +
					"is a function",
			);
		},
	);

	it("should register a backend the config lists the plugin object for", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, INLINE_S3_PLUGIN_CONFIG);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: unusedImporter },
			{ cwd },
		);

		expect(result.success).toBeTrue();
	});

	it("should resolve every plugins entry to the name of the plugin that loaded", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, INLINE_S3_PLUGIN_CONFIG);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: unusedImporter },
			{ cwd },
		);

		assert(result.success);

		expect(result.data.plugins).toStrictEqual(["@example/state-s3"]);
	});

	it("should reject a state key an inline plugin's backend did not declare", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			...INLINE_S3_PLUGIN_DECLARATION,
			"export default {",
			"  environments: { production: {} },",
			"  plugins: [plugin],",
			"  state: { backend: 's3', bucket: 'my-bucket', endpoint: 'https://example.invalid' },",
			"};",
		]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: unusedImporter },
			{ cwd },
		);

		assert(!result.success);

		expect(result.err.kind).toBe("validationFailed");
	});

	it("should name an inline plugin by its own name when it contests a backend", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"import { type } from 'arktype';",
			"const plugin = {",
			"  name: '@example/state-gist',",
			"  stateBackends: [",
			"    {",
			"      name: 'gist',",
			"      createPort: () => ({ err: { reason: 'unused' }, success: false }),",
			"      schema: type({ gistId: 'string' }),",
			"    },",
			"  ],",
			"};",
			"export default { environments: { production: {} }, plugins: [plugin] };",
		]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: unusedImporter },
			{ cwd },
		);

		assert(!result.success);
		assert(result.err.kind === "stateBackendConflict");

		expect(result.err.backend).toBe("gist");
		expect(result.err.specifiers).toStrictEqual(["@bedrock-rbx/core", "@example/state-gist"]);
	});

	it("should name a nameless inline plugin by its position in the list", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			...INLINE_S3_PLUGIN_DECLARATION,
			"export default {",
			"  environments: { production: {} },",
			"  plugins: [plugin, {}],",
			"};",
		]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: unusedImporter },
			{ cwd },
		);

		assert(!result.success);
		assert(result.err.kind === "pluginLoadFailed");

		expect(result.err.specifier).toBe("plugins[1]");
		expect(result.err.reason).toBe("invalidExport");
		expect(result.err.message).toBe("expected the plugin to name itself");
	});

	it("should take an inline plugin alongside one named by specifier", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			...INLINE_S3_PLUGIN_DECLARATION,
			"export default {",
			"  environments: { production: {} },",
			"  plugins: ['@example/state-gcs', plugin],",
			"  state: { backend: 's3', bucket: 'my-bucket' },",
			"};",
		]);

		const imported: Array<string> = [];
		async function importModule(specifier: string): Promise<ImportResult> {
			imported.push(specifier);
			return { data: { default: { name: specifier } }, success: true };
		}

		const result = await loadConfigWith({ evaluator: unusedEvaluator, importModule }, { cwd });

		expect(result.success).toBeTrue();
		expect(imported).toStrictEqual(["@example/state-gcs"]);
	});

	it("should import nothing when the config declares no plugins", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, ["export default { environments: { production: {} } };"]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: unusedImporter },
			{ cwd },
		);

		expect(result.success).toBeTrue();
	});
});

describe(bootstrapDirectoryPrefix, () => {
	it("should embed the supplied pid between the shared prefix and a trailing separator", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(bootstrapDirectoryPrefix(12_345)).toBe("bedrock-luau-bootstrap-12345-");
	});

	it("should produce distinct prefixes for distinct process ids so parallel workers cannot collide", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(bootstrapDirectoryPrefix(1)).not.toBe(bootstrapDirectoryPrefix(2));
	});
});

describe("nullish resource fields", () => {
	const productLines = [
		"  products: {",
		"    'gem-pack': { name: 'Gem Pack', description: 'Gems.', price: 100 },",
		"  },",
	] as const;

	it("should reject a null overlay price in the main TypeScript file", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(4);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { staging: { products: { 'gem-pack': { price: null } } } },",
			...productLines,
			"};",
		]);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "validationFailed");

		expect(result.err.sourceFile).toMatch(/bedrock\.config\.ts$/);
		expect(result.err.issues).toHaveLength(1);
		expect(result.err.issues[0]!.path).toStrictEqual([
			"environments",
			"staging",
			"products",
			"gem-pack",
			"price",
		]);
		expect(result.err.issues[0]!.message).toMatch(
			/^is null in .*bedrock\.config\.ts: write `\$none` to turn the field off, or remove the key to inherit it$/,
		);
	});

	it("should reject a present undefined in the main TypeScript file", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  universe: { privateServerPriceRobux: undefined, universeId: '1' },",
			"};",
		]);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "validationFailed");

		expect(result.err.issues[0]!.path).toStrictEqual(["universe", "privateServerPriceRobux"]);
		expect(result.err.issues[0]!.message).toMatch(/^is undefined in .*bedrock\.config\.ts: /);
	});

	it("should reject a null overlay price in the main YAML file", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFileSync(
			join(cwd, "bedrock.config.yaml"),
			[
				"environments:",
				"  staging:",
				"    products:",
				"      gem-pack: { price: null }",
				"products:",
				"  gem-pack: { name: Gem Pack, description: Gems., price: 100 }",
				"",
			].join("\n"),
		);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "validationFailed");

		expect(result.err.issues[0]!.path).toStrictEqual([
			"environments",
			"staging",
			"products",
			"gem-pack",
			"price",
		]);
		expect(result.err.issues[0]!.message).toContain("bedrock.config.yaml");
	});

	it("should reject a null the main file lays over an extended value", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFileSync(
			join(cwd, "base.yaml"),
			"environments:\n  staging:\n    products:\n      gem-pack: { price: 100 }\n",
		);
		writeFixtureConfig(cwd, [
			"export default {",
			"  extends: './base.yaml',",
			"  environments: { staging: { products: { 'gem-pack': { price: null } } } },",
			...productLines,
			"};",
		]);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "validationFailed");

		expect(result.err.issues[0]!.message).toContain("bedrock.config.ts");
	});

	it("should reject a null in an extended YAML layer and name that layer", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFileSync(join(cwd, "base.yaml"), "universe:\n  twitchSocialLink: null\n");
		writeFixtureConfig(cwd, [
			"export default {",
			"  extends: './base.yaml',",
			"  environments: { production: {} },",
			"  universe: { universeId: '1' },",
			"};",
		]);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "validationFailed");

		expect(result.err.issues[0]!.path).toStrictEqual(["universe", "twitchSocialLink"]);
		expect(result.err.issues[0]!.message).toMatch(/^is null in .*base\.yaml: /);
	});

	it("should reject a present undefined in an extended TypeScript layer", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFileSync(
			join(cwd, "base.ts"),
			"export default { products: { 'gem-pack': { price: undefined } } };\n",
		);
		writeFixtureConfig(cwd, [
			"export default {",
			"  extends: './base.ts',",
			"  environments: { production: {} },",
			...productLines,
			"};",
		]);

		const result = await loadConfig({ cwd });

		assert(!result.success);
		assert(result.err.kind === "validationFailed");

		expect(result.err.issues[0]!.path).toStrictEqual(["products", "gem-pack", "price"]);
		expect(result.err.issues[0]!.message).toContain("base.ts");
	});

	it("should still load a plugin state block that holds null", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const cwd = createTemporaryDirectory(onTestFinished);
		writeFixtureConfig(cwd, [
			"export default {",
			"  environments: { production: {} },",
			"  plugins: ['@example/state-s3'],",
			"  state: { backend: 's3', bucket: 'my-bucket', region: null },",
			"};",
		]);

		const result = await loadConfigWith(
			{ evaluator: unusedEvaluator, importModule: importNullableS3Plugin },
			{ cwd },
		);

		expect(result.success).toBeTrue();
	});
});

async function importNullableS3Plugin(): Promise<ImportResult> {
	return {
		data: {
			default: {
				name: "@example/state-s3",
				stateBackends: [
					{
						name: "s3",
						createPort: unusedBuilder,
						schema: type({ "bucket": "string > 0", "region?": "string | null" }),
					},
				],
			},
		},
		success: true,
	};
}

describe(loadProjectAsync, () => {
	it("should report the file the config was read from in the platform's path form", async ({
		expect,
	}) => {
		expect.assertions(2);

		const read = await withTemporaryDirectory(async (cwd) => {
			const expected = join(cwd, "bedrock.config.yaml");
			writeFileSync(
				expected,
				["environments:", "  production: {}", "universe:", "  universeId: '1'", ""].join(
					"\n",
				),
			);
			const loaded = await loadProjectAsync({ cwd });
			assert(loaded.success, JSON.stringify(loaded));
			const sourceFile = String(loaded.data.sourceFile);
			return { expected: realpathSync(expected), file: realpathSync(sourceFile), sourceFile };
		});

		expect(read.file).toBe(read.expected);
		expect(read.sourceFile).toBe(normalize(read.sourceFile));
	});
});
