import { fromAny } from "@total-typescript/shoehorn";

import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, it, type TestContext, vi } from "vitest";

import type { ProgDeps as ProgDependencies } from "#src/cli/index";
import { createProg } from "#src/cli/index";
import type { MigratePromptPort } from "#src/cli/migrate-prompt-port";
import { EMPTY_PLUGIN_REGISTRY } from "#src/core/plugin-registry";
import { fakeClackPort } from "#tests/helpers/clack";
import { fakeMigratePromptPort } from "#tests/helpers/migrate-prompt-port";
import type { CapturedStreams } from "#tests/helpers/streams";
import { captureStreams } from "#tests/helpers/streams";

const require = createRequire(import.meta.url);
const manifest: { readonly version: string } = fromAny(require("../../../package.json"));

// Static import keeps the CLI module's evaluation out of any individual
// test's per-test coverage map. A `vi.resetModules() + await import(...)`
// or even a plain dynamic import inside a test would attribute every
// transitively-imported top-level statement to that test, classifying
// genuinely-static schema mutants as "covered" (and surviving) instead
// of "ignored" by `ignoreStatic`.
//
// Strip the Stryker sandbox segment so the spawned child resolves
// modules against the canonical source tree. Bun 1.3.13 returns the
// package directory itself (EISDIR on `node_modules/sade`) when looking
// up dependencies from inside `.stryker-tmp/sandbox-XXX/`, but resolves
// the same dependencies correctly when pointed at the real package
// path. This test only verifies that module evaluation produces no
// side effects; the mutants live in the in-process suites below, so
// using the canonical path here costs no coverage.
const RAW_IMPORT_HOOKS = fileURLToPath(
	new URL("../../helpers/raw-import-hooks.ts", import.meta.url),
);
const CLI_ENTRY = fileURLToPath(new URL("../../../src/cli/index.ts", import.meta.url)).replace(
	/([\\/])\.stryker-tmp\1sandbox-[^\\/]+/,
	"",
);

/**
 * Capture stdout, stderr and the console for the current test, and fail it if
 * the parsed command reaches `process.exit`.
 *
 * @param onTestFinished - The calling test's `onTestFinished` hook.
 * @returns The live capture buffers.
 */
function startCapture(onTestFinished: TestContext["onTestFinished"]): CapturedStreams {
	const streams = captureStreams({ console: true });
	const exitSpy = vi.spyOn(process, "exit").mockImplementation((code): never => {
		throw new Error(`unexpected process.exit(${String(code)}) during captured run`);
	});
	onTestFinished(() => {
		exitSpy.mockRestore();
	});
	return streams;
}

/**
 * An `exit` slot that resolves a promise with the code it was called with,
 * so a test can await the end of an action `sade.parse` dispatched without
 * awaiting its (typed `void`) return value.
 *
 * @returns The exit slot and the promise of the code it receives.
 */
function deferredExit(): { exit: (code: number) => void; exited: Promise<number> } {
	function noop(): void {}

	let settle: (code: number) => void = noop;

	const exited = new Promise<number>((resolve) => {
		settle = resolve;
	});
	return {
		exit: (code) => {
			settle(code);
		},
		exited,
	};
}

const STALE_TYPES = new Map([[join("/project", ".bedrock/config.luau"), "stale"]]);

async function readStaleTypesAsync(path: string): Promise<string | undefined> {
	return STALE_TYPES.get(path);
}

function cancellingMigratePromptPort(): MigratePromptPort {
	const port = fakeMigratePromptPort();
	vi.mocked(port.promptConfigFormat).mockResolvedValue({
		err: { kind: "cancelled" },
		success: false,
	});
	return port;
}

describe("cli program factory", () => {
	// Spawn Node to import the CLI module in a fresh process so the test
	// captures real side-effects of module evaluation. An in-process
	// `vi.resetModules()` + dynamic import would attribute every
	// transitively-imported top-level statement to this test under
	// stryker's per-test coverage, classifying genuinely-static mutants
	// (e.g. schema collection regex literals) as "covered" and surfacing
	// them as Survived instead of Ignored.
	it("should not produce stdout or stderr writes during module evaluation", ({ expect }) => {
		expect.assertions(3);

		const result = spawnSync(
			process.execPath,
			[
				"--conditions",
				"source",
				"--import",
				pathToFileURL(RAW_IMPORT_HOOKS).href,
				"--input-type",
				"module",
				"-e",
				`await import(${JSON.stringify(pathToFileURL(CLI_ENTRY).href)})`,
			],
			{ encoding: "utf8" },
		);

		expect(result.status).toBe(0);
		expect(result.stdout).toBe("");
		expect(result.stderr).toBe("");
	});

	it("should print 'bedrock, <pkg.version>' when --version is parsed", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "--version"]);

		const captured = stdout.join("");

		expect(captured).toContain("bedrock,");
		expect(captured).toContain(manifest.version);
	});

	it("should describe the program in --help output", ({ expect, onTestFinished }) => {
		expect.assertions(2);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "--help"]);

		const captured = stdout.join("");

		expect(captured).toContain("bedrock");
		expect(captured).toContain("Roblox");
	});

	it("should describe the deploy subcommand and each of its flags in 'deploy --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "deploy", "--help"]);

		const captured = stdout.join("");

		expect(captured).toContain("Reconcile");
		expect(captured).toContain("Target environment");
		expect(captured).toContain("Config file path");
		expect(captured).toContain("BEDROCK_API_KEY");
		expect(captured).toContain("BEDROCK_GITHUB_TOKEN");
	});

	it("should describe the build subcommand and each of its flags in 'build --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "build", "--help"]);

		const captured = stdout.join("");

		expect(captured).toContain(".bedrock/build.ts");
		expect(captured).toContain("Target environment");
		expect(captured).toContain("Config file path");
		expect(captured).toContain("BEDROCK_API_KEY");
		expect(captured).toContain("BEDROCK_GITHUB_TOKEN");
	});

	it("should describe the diff subcommand and each of its flags in 'diff --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "diff", "--help"]);

		const captured = stdout.join("");

		expect(captured).toContain("Preview the operations");
		expect(captured).toContain("Target environment");
		expect(captured).toContain("Config file path");
		expect(captured).toContain("BEDROCK_API_KEY");
		expect(captured).toContain("BEDROCK_GITHUB_TOKEN");
	});

	it("should describe the provision subcommand and each of its flags in 'provision --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "provision", "--help"]);

		const captured = stdout.join("");

		expect(captured).toContain("Mint assets and run codegen");
		expect(captured).toContain("Target environment");
		expect(captured).toContain("Config file path");
		expect(captured).toContain("BEDROCK_API_KEY");
		expect(captured).toContain("BEDROCK_GITHUB_TOKEN");
	});

	it("should describe the publish subcommand and each of its flags in 'publish --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "publish", "--help"]);

		const captured = stdout.join("");

		expect(captured).toContain("Upload on-disk place artifacts");
		expect(captured).toContain("Target environment");
		expect(captured).toContain("Config file path");
		expect(captured).toContain("BEDROCK_API_KEY");
		expect(captured).toContain("BEDROCK_GITHUB_TOKEN");
	});

	it("should describe the migrate subcommand and its --from flag in 'migrate --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "migrate", "--help"]);

		const captured = stdout.join("");

		expect(captured).toContain("Translate a state file from another tool");
		expect(captured).toContain("--from");
		expect(captured).toContain("Source format to migrate from");
	});

	it("should describe the state push subcommand and each of its flags in 'state push --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "state", "push", "--help"]);

		const captured = stdout.join("");

		expect(captured).toContain("Push a state file");
		expect(captured).toContain("Target environment");
		expect(captured).toContain("Config file path");
		expect(captured).toContain("BEDROCK_API_KEY");
		expect(captured).toContain("BEDROCK_GITHUB_TOKEN");
	});

	it("should describe the state unlock subcommand and each of its flags in 'state unlock --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "state", "unlock", "--help"]);

		const captured = stdout.join("");

		expect(captured).toContain("Take an environment's state lock away");
		expect(captured).toContain("Target environment");
		expect(captured).toContain("Config file path");
	});

	it("should describe the import subcommand and each of its flags in 'import --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "import", "--help"]);

		const captured = stdout.join("");
		const lines = captured.split("\n");

		expect(captured).toContain(
			"Import live items into config and adopt unmanaged universe and place fields",
		);
		expect(captured).toContain(
			"Only read these kinds, comma-separated: game-pass, developer-product, badge, place, universe",
		);
		expect(
			[
				["Environment to import from", "--environment"],
				["<kind>:<id>", "--select"],
				["Only read these kinds", "--kind"],
				["same-name item", "--link"],
				["without prompts", "--yes"],
				["Config file path", "--config"],
				["BEDROCK_API_KEY", "--api-key"],
				["BEDROCK_GITHUB_TOKEN", "--github-token"],
				["retry attempts", "--verbose"],
			].map(([text, flag]) => {
				return [flag, lines.find((line) => line.includes(String(text)))!.trim()];
			}),
		).toStrictEqual([
			["--environment", expect.stringMatching(/^--environment\s/)],
			["--select", expect.stringMatching(/^--select\s/)],
			["--kind", expect.stringMatching(/^--kind\s/)],
			["--link", expect.stringMatching(/^--link\s/)],
			["--yes", expect.stringMatching(/^--yes\s/)],
			["--config", expect.stringMatching(/^--config\s/)],
			["--api-key", expect.stringMatching(/^--api-key\s/)],
			["--github-token", expect.stringMatching(/^--github-token\s/)],
			["--verbose", expect.stringMatching(/^--verbose\s/)],
		]);
	});

	it("should describe the setup subcommand and each of its flags in 'setup --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "setup", "--help"]);

		const captured = stdout.join("");

		expect(captured).toContain("the project's Luau config (.luaurc or .config.luau)");
		expect(captured).toContain("--alias");
		expect(captured).toContain(
			"Alias to declare in .luaurc or .config.luau instead of bedrock (remembered)",
		);
		expect(captured).toContain("--types-path");
		expect(captured).toContain(
			"Where to write the types instead of .bedrock/config.luau (remembered)",
		);
	});

	it("should describe the --check flag in 'setup --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "setup", "--help"]);

		expect(stdout.join("")).toMatch(
			/--check\s+Exit non-zero when the Luau types are stale or missing, writing nothing/,
		);
	});

	it("should route 'bedrock setup --check' to a check that writes nothing", async ({
		expect,
	}) => {
		expect.assertions(2);

		const writeFile = vi.fn<(path: string, contents: string) => Promise<void>>();
		const { exit, exited } = deferredExit();
		const prog = createProg({
			clack: fakeClackPort(),
			exit,
			luauConfigSource: "return {}\n",
			projectRoot: "/project",
			readOptionalTextFile: readStaleTypesAsync,
			writeFile,
		});

		prog.parse(["node", "bedrock", "setup", "--check"]);

		await expect(exited).resolves.toBe(1);
		expect(writeFile).not.toHaveBeenCalled();
	});

	it("should describe the state move subcommand and each of its flags in 'state move --help' output", ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(5);

		const prog = createProg();

		const { stdout } = startCapture(onTestFinished);

		prog.parse(["node", "bedrock", "state", "move", "--help"]);

		const captured = stdout.join("");
		const lines = captured.split("\n");

		expect(captured).toContain("Move an environment's state onto another backend");
		expect(lines.find((line) => line.includes("Backend to move onto"))).toContain("--to ");
		expect(lines.find((line) => line.includes("One destination coordinate"))).toContain(
			"--to-<key>",
		);
		expect(
			lines.find((line) => line.includes("Overwrite state the destination already holds")),
		).toContain("--force");
		expect(lines.find((line) => line.includes("Survey what would move"))).toContain(
			"--dry-run",
		);
	});

	it("should route 'bedrock import' with each --select and --kind to the import action", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { exit, exited } = deferredExit();
		const importItems = vi.fn<NonNullable<ProgDependencies["importItems"]>>(async () => {
			return {
				data: {
					adopted: [],
					configWritten: false,
					edits: [],
					iconFallbacks: [],
					iconsWritten: [],
					links: [],
					redacted: [],
					refused: [],
					unreadStates: [],
				},
				success: true,
			};
		});
		const prog = createProg({
			clack: fakeClackPort(),
			exit,
			importItems,
			loadProject: async () => {
				return {
					data: {
						config: { environments: { production: {} } },
						plugins: EMPTY_PLUGIN_REGISTRY,
					},
					success: true,
				};
			},
		});

		prog.parse([
			"node",
			"bedrock",
			"import",
			"--environment",
			"production",
			"--select",
			"game-pass:1",
			"--select",
			"badge:2",
			"--kind",
			"game-pass,badge",
			"--yes",
		]);

		await expect(exited).resolves.toBe(0);
		expect(importItems.mock.calls[0]![0]).toMatchObject({
			kinds: ["gamePass", "badge"],
			selections: [
				{ kind: "gamePass", robloxId: "1" },
				{ kind: "badge", robloxId: "2" },
			],
		});
	});

	it("should route 'bedrock state unlock' to the state-unlock action", async ({ expect }) => {
		expect.assertions(2);

		const clack = fakeClackPort();
		const { exit, exited } = deferredExit();
		const prog = createProg({
			clack,
			exit,
			loadProject: async () => {
				return {
					err: { kind: "fileNotFound", searchedFrom: "/project" },
					success: false,
				};
			},
		});

		prog.parse(["node", "bedrock", "state", "unlock", "--env", "production"]);

		await expect(exited).resolves.toBe(1);
		expect(clack.intro).toHaveBeenCalledExactlyOnceWith("bedrock state unlock");
	});

	it("should route 'bedrock state push' to the state-push action", async ({ expect }) => {
		expect.assertions(2);

		const clack = fakeClackPort();
		const { exit, exited } = deferredExit();
		const prog = createProg({
			clack,
			exit,
			loadProject: async () => {
				return {
					err: { kind: "fileNotFound", searchedFrom: "/project" },
					success: false,
				};
			},
		});

		prog.parse(["node", "bedrock", "state", "push", "--env", "production"]);

		await expect(exited).resolves.toBe(1);
		expect(clack.intro).toHaveBeenCalledExactlyOnceWith("bedrock state push");
	});

	it("should carry the destination coordinates through to the move", async ({ expect }) => {
		expect.assertions(2);

		const clack = fakeClackPort();
		const { exit, exited } = deferredExit();
		const moveState = vi.fn<NonNullable<ProgDependencies["moveState"]>>(async () => {
			return {
				data: { decisions: new Map(), locking: new Map(), moved: [] },
				success: true,
			};
		});
		const prog = createProg({
			clack,
			exit,
			loadProject: async () => {
				return {
					data: {
						config: {
							environments: { production: {} },
							state: { backend: "gist", gistId: "source" },
						},
						plugins: EMPTY_PLUGIN_REGISTRY,
					},
					success: true,
				};
			},
			moveState,
		});

		prog.parse([
			"node",
			"bedrock",
			"state",
			"move",
			"--env",
			"production",
			"--to",
			"gist",
			"--to-gistId",
			"destination",
		]);

		await expect(exited).resolves.toBe(0);
		expect(moveState).toHaveBeenCalledWith(
			expect.anything(),
			expect.objectContaining({ destination: { backend: "gist", gistId: "destination" } }),
		);
	});

	it.for([
		["state unlock", ["state", "unlock", "--env", "production"]],
		["state push", ["state", "push", "--env", "production"]],
		["state move", ["state", "move", "--env", "production", "--to", "gist"]],
		["deploy", ["deploy", "--env", "production"]],
		["build", ["build", "--env", "production"]],
		["diff", ["diff", "--env", "production"]],
		["provision", ["provision", "--env", "production"]],
		["publish", ["publish", "--env", "production"]],
		["migrate", ["migrate", "state.json", "--from", "mantle"]],
		["import", ["import", "--environment", "production", "--select", "badge:1", "--yes"]],
	] as const)(
		"should warn about stale luau config types before running '%s'",
		async ([, argv], { expect }) => {
			expect.assertions(1);

			const warn = vi.fn<(message: string) => void>();
			const { exit, exited } = deferredExit();
			const prog = createProg({
				clack: fakeClackPort(),
				exit,
				loadProject: async () => {
					return {
						err: { kind: "fileNotFound", searchedFrom: "/project" },
						success: false,
					};
				},
				luauConfigSource: "return {}\n",
				migratePromptPort: cancellingMigratePromptPort(),
				projectRoot: "/project",
				readOptionalTextFile: readStaleTypesAsync,
				readTextFile: async () => {
					throw new Error("no state file");
				},
				warn,
			});

			prog.parse(["node", "bedrock", ...argv]);
			await exited;

			expect(warn).toHaveBeenCalledExactlyOnceWith(
				`${join("/project", ".bedrock/config.luau")} is out of date for this bedrock version; run bedrock setup to refresh it`,
			);
		},
	);

	it("should not warn about stale luau config types before 'setup'", async ({ expect }) => {
		expect.assertions(1);

		const warn = vi.fn<(message: string) => void>();
		const { exit, exited } = deferredExit();
		const prog = createProg({
			clack: fakeClackPort(),
			exit,
			luauConfigSource: "return {}\n",
			mkdir: async () => {},
			projectRoot: "/project",
			readOptionalTextFile: readStaleTypesAsync,
			warn,
			writeFile: async () => {},
		});

		prog.parse(["node", "bedrock", "setup"]);
		await exited;

		expect(warn).not.toHaveBeenCalled();
	});
});
