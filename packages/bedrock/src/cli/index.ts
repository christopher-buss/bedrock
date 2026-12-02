import sade from "sade";
import type { Sade } from "sade";

import manifest from "../../package.json" with { type: "json" };
import type { PluginRegistry } from "../core/plugin-registry.ts";
import type { StateBackendFetch } from "../core/plugin.ts";
import type { ConfigLuauEditor } from "../ports/config-luau-editor.ts";
import type { ProgressPort } from "../ports/progress-port.ts";
import type { buildStatePort as defaultBuildStatePort } from "../shell/build-state-port.ts";
import type {
	deploy as defaultDeploy,
	provision as defaultProvision,
	publish as defaultPublish,
} from "../shell/deploy.ts";
import type { forceReleaseStateLockAsync as defaultForceReleaseStateLock } from "../shell/force-release-state-lock.ts";
import type { importItemsAsync as defaultImportItems } from "../shell/import-items.ts";
import type { loadProjectAsync as defaultLoadProject } from "../shell/load-config.ts";
import type { migrateMantleState as defaultMigrateMantleState } from "../shell/migrate-mantle-state.ts";
import type { moveStateAsync as defaultMoveState } from "../shell/move-state.ts";
import type { previewDiffAsync as defaultPreviewDiff } from "../shell/preview-diff.ts";
import { buildCommand } from "./commands/build.ts";
import { deployCommand } from "./commands/deploy.ts";
import { diffCommand } from "./commands/diff.ts";
import { importCommand } from "./commands/import.ts";
import { migrateCommand } from "./commands/migrate.ts";
import { provisionCommand } from "./commands/provision.ts";
import { publishCommand } from "./commands/publish.ts";
import { setupCommand } from "./commands/setup.ts";
import { stateMoveCommand } from "./commands/state-move.ts";
import { statePushCommand } from "./commands/state-push.ts";
import { stateUnlockCommand } from "./commands/state-unlock.ts";
import type { discoverOverride as defaultDiscoverOverride } from "./discover-override.ts";
import type { ImportPromptPort } from "./import-prompt-port.ts";
import type { SignalSource } from "./interrupt-signals.ts";
import { withLuauTypesCheck } from "./luau-types-check.ts";
import type { MigratePromptPort } from "./migrate-prompt-port.ts";
import { KIND_NAMES } from "./parse-import-options.ts";
import type { ClackPort } from "./render.ts";
import type { Spawner } from "./spawner.ts";

export { createClackPort } from "./clack-port.ts";

const PROGRAM_NAME = "bedrock";
const PROGRAM_DESCRIBE = "Infrastructure-as-Code deployment tool for Roblox";
const VERBOSE_OPTION = [
	"--verbose",
	"Print retry attempts, stacks, and cause chains for failures",
] as const;

/**
 * Dependency seam for the bedrock CLI program. Every slot is optional;
 * command actions resolve a real default when a slot is omitted.
 */
export interface ProgDeps {
	/**
	 * Builds a `StatePort` from a resolved state config; defaults to the
	 * public `buildStatePort`.
	 */
	readonly buildStatePort?: typeof defaultBuildStatePort;
	/**
	 * Output port; defaults to a real `@clack/prompts` adapter inside command
	 * actions.
	 */
	readonly clack?: ClackPort;
	/**
	 * Reads and edits the aliases of a `.config.luau` for `setup` and the
	 * Luau types check; defaults to the `lute`-backed editor.
	 */
	readonly configLuauEditor?: ConfigLuauEditor;
	/** Reconciles config to upstream state; defaults to the public `deploy`. */
	readonly deploy?: typeof defaultDeploy;
	/**
	 * Discovers a `.bedrock/<command>.ts` override path; defaults to the real
	 * `discoverOverride`.
	 */
	readonly discoverOverride?: typeof defaultDiscoverOverride;
	/**
	 * Process exit handle; defaults to `process.exit` so tests can intercept
	 * termination. The production default never returns; test stubs are free to
	 * return void.
	 */
	readonly exit?: (code: number) => void;
	/**
	 * Transport a plugin fetching the previous tool's state routes its
	 * requests through; omitted, the plugin falls back to the runtime's own
	 * `fetch`.
	 */
	readonly fetch?: StateBackendFetch;
	/**
	 * File-check seam used by `import` so an icon download overwrites no
	 * file; defaults to `node:fs/promises.stat`.
	 */
	readonly fileExists?: (path: string) => Promise<boolean>;
	/**
	 * Takes an environment's hold away; defaults to the public
	 * `forceReleaseStateLockAsync`.
	 */
	readonly forceReleaseStateLock?: typeof defaultForceReleaseStateLock;
	/**
	 * Imports live items into config for `import`; defaults to
	 * `importItemsAsync`.
	 */
	readonly importItems?: typeof defaultImportItems;
	/**
	 * Prompt port for the `bedrock import` picker; defaults to
	 * `createDefaultImportPromptPort()`.
	 */
	readonly importPromptPort?: ImportPromptPort;
	/**
	 * Project loader; defaults to the public `loadProjectAsync`, whose
	 * result carries both the validated config and what its `plugins`
	 * entries declared.
	 */
	readonly loadProject?: typeof defaultLoadProject;
	/**
	 * The `@bedrock/config` Luau source `setup` writes; defaults to the
	 * source this bedrock version ships.
	 */
	readonly luauConfigSource?: string;
	/** Mantle state migrator; defaults to the public `migrateMantleState`. */
	readonly migrateMantleState?: typeof defaultMigrateMantleState;
	/**
	 * Domain-specific prompt port for the migrate command; defaults to
	 * `createDefaultMigratePromptPort()`.
	 */
	readonly migratePromptPort?: MigratePromptPort;
	/**
	 * Directory-create seam used by the migrate command for the local-dump
	 * backend and by a reconcile command dumping an unsaved state; defaults
	 * to `node:fs/promises.mkdir` with `recursive: true`.
	 */
	readonly mkdir?: (path: string) => Promise<void>;
	/**
	 * Relocates state between **Backend**s; defaults to the public
	 * `moveStateAsync`.
	 */
	readonly moveState?: typeof defaultMoveState;
	/**
	 * What the loaded plugins declared, which decides the **Backend**s the
	 * migrate command offers beyond the builtins. Defaults to what a
	 * discoverable project config registered, or to nothing when the
	 * project has no config yet.
	 */
	readonly plugins?: PluginRegistry;
	/**
	 * Read-only preview of operations; defaults to the internal `previewDiff`
	 * shell helper.
	 */
	readonly previewDiff?: typeof defaultPreviewDiff;
	/**
	 * Progress port that receives per-env deploy outcomes; defaults to the
	 * clack-backed adapter.
	 */
	readonly progress?: ProgressPort;
	/**
	 * Project root passed to override discovery and used to locate the
	 * recovery dumps; defaults to `process.cwd()`.
	 */
	readonly projectRoot?: string;
	/**
	 * Runs the asset stage plus codegen; defaults to the public `provision`.
	 */
	readonly provision?: typeof defaultProvision;
	/**
	 * Publishes on-disk artifacts for pending-rebuild places; defaults to the
	 * public `publish`.
	 */
	readonly publish?: typeof defaultPublish;
	/**
	 * File-read seam used by `import` to compare a root icon file with a
	 * live icon; defaults to `node:fs/promises.readFile`.
	 */
	readonly readFile?: (path: string) => Promise<Uint8Array>;
	/**
	 * File-read seam used by `setup` for files that may be absent; defaults
	 * to `node:fs/promises.readFile` in UTF-8, resolving `undefined` for a
	 * missing file.
	 */
	readonly readOptionalTextFile?: (path: string) => Promise<string | undefined>;
	/**
	 * File-read seam used by `state push` to read a recovery dump; defaults
	 * to `node:fs/promises.readFile` in UTF-8.
	 */
	readonly readTextFile?: (path: string) => Promise<string>;
	/**
	 * File-delete seam used by `state push` to consume a recovery dump it
	 * pushed; defaults to `node:fs/promises.rm` with `force: true`.
	 */
	readonly removeFile?: (path: string) => Promise<void>;
	/**
	 * File-move seam used by `setup` to move an edited `.config.luau` into
	 * place; defaults to `node:fs/promises.rename`.
	 */
	readonly rename?: (from: string, to: string) => Promise<void>;
	/**
	 * Where `deploy`, `provision` and `publish` listen for SIGINT and
	 * SIGTERM; defaults to `node:process`.
	 */
	readonly signals?: SignalSource;
	/**
	 * Child-process spawner used to launch override scripts; defaults to
	 * `createDefaultSpawner()`.
	 */
	readonly spawner?: Spawner;
	/**
	 * Stderr seam for the warnings every command but `setup` prints when
	 * `.bedrock/config.luau` is stale or the project's `.config.luau` does
	 * not point the alias at it; defaults to `process.stderr`.
	 */
	readonly warn?: (message: string) => void;
	/**
	 * File-write seam used by the migrate command to emit the bedrock config
	 * file and by a reconcile command dumping an unsaved state; defaults to
	 * `node:fs/promises.writeFile`.
	 */
	readonly writeFile?: (path: string, contents: string) => Promise<void>;
}

const ALLOW_SPEND_DESCRIBE: Readonly<Record<string, string>> = {
	deploy: "Let badge creates beyond the free quota be paid for, up to the environment's spendLimit",
	diff: "Show what deploy --allow-spend would pay for badge creates beyond the free quota",
};

/**
 * The reconcile-style subcommands, each sharing the `withCommonOptions` flag
 * surface. `migrate` is registered separately because it takes a positional
 * argument and its own flags.
 */
const RECONCILE_COMMANDS = [
	{
		name: "deploy",
		action: deployCommand,
		describe: "Reconcile a project's resources against the configured environment(s)",
	},
	{
		name: "build",
		action: buildCommand,
		describe: "Run the project's .bedrock/build.ts override to produce place artifacts",
	},
	{
		name: "diff",
		action: diffCommand,
		describe: "Preview the operations a deploy would apply, without writing state",
	},
	{
		name: "provision",
		action: provisionCommand,
		describe: "Mint assets and run codegen without building or publishing a place",
	},
	{
		name: "publish",
		action: publishCommand,
		describe: "Upload on-disk place artifacts pending a rebuild, without minting or codegen",
	},
] as const;

/**
 * Construct the bedrock CLI program. Pure factory: no `process.argv` parsing,
 * no clack output, no exits. Callers (the `run.ts` shim, integration tests)
 * call `.parse()` on the returned sade instance.
 * @param deps - Dependency overrides for command actions. Each command
 *   resolves its own defaults from any omitted slots.
 * @returns A configured sade program with the bedrock name, description, and
 *   the currently installed `@bedrock-rbx/core` version, plus the registered
 *   `build`, `deploy`, `diff`, `provision`, `publish`, `state push`,
 *   `state unlock`, `state move`, `setup`, `migrate`, and `import` commands.
 */
export function createProg(deps: ProgDeps = {}): Sade {
	const prog = sade(PROGRAM_NAME).describe(PROGRAM_DESCRIBE).version(manifest.version);

	for (const { name, action, describe } of RECONCILE_COMMANDS) {
		withSpendOption(name, withCommonOptions(prog.command(name).describe(describe))).action(
			withLuauTypesCheck(deps, action(deps)),
		);
	}

	withCommonOptions(
		prog
			.command("state push")
			.describe("Push a state file a failed write dumped locally to the configured backend"),
	).action(withLuauTypesCheck(deps, statePushCommand(deps)));

	withCommonOptions(
		prog
			.command("state unlock")
			.describe("Take an environment's state lock away, whichever run is holding it"),
	).action(withLuauTypesCheck(deps, stateUnlockCommand(deps)));

	withCommonOptions(
		prog
			.command("state move")
			.describe("Move an environment's state onto another backend, leaving the source copy")
			.option("--to", "Backend to move onto (gist, or one a loaded plugin declared)")
			.option("--to-<key>", "One destination coordinate, named as that backend declares it")
			.option("--force", "Overwrite state the destination already holds")
			.option("--dry-run", "Survey what would move and write nothing"),
	).action(withLuauTypesCheck(deps, stateMoveCommand(deps)));

	registerProjectCommands(prog, deps);

	return prog;
}

/**
 * Register `import`, which takes `--environment`, `--select`, `--kind`,
 * `--link` and `--yes` beside the credential flags.
 * @param prog - The sade program being built.
 * @param deps - Dependency overrides passed through to the action.
 */
function registerImportCommand(prog: Sade, deps: ProgDeps): void {
	prog.command("import")
		.describe("Import live items into config and adopt unmanaged universe and place fields")
		.option("--environment", "Environment to import from")
		.option(
			"--select",
			"Item to import or universe or place to adopt, as <kind>:<id> (repeat for multiple)",
		)
		.option("--kind", `Only read these kinds, comma-separated: ${KIND_NAMES.join(", ")}`)
		.option(
			"--link",
			"With --yes: auto links each item to its same-name item in every other Environment; none (the default) links nothing",
		)
		.option("--yes", "Import the selected items without prompts")
		.option("--config", "Config file path (overrides discovery)")
		.option("--api-key", "Override the BEDROCK_API_KEY environment variable")
		.option("--github-token", "Override the BEDROCK_GITHUB_TOKEN environment variable")
		.option(...VERBOSE_OPTION)
		.action(withLuauTypesCheck(deps, importCommand(deps)));
}

/**
 * Register the project-preparation subcommands: `migrate`, which takes a
 * positional argument and its own flags, `setup`, which takes `--alias`
 * and `--types-path`, and `import`, which takes `--environment` and
 * `--select`.
 * @param prog - The sade program being built.
 * @param deps - Dependency overrides passed through to each command action.
 */
function registerProjectCommands(prog: Sade, deps: ProgDeps): void {
	prog.command("migrate [stateFilePath]")
		.describe("Translate a state file from another tool into a bedrock project")
		.option("--from", "Source format to migrate from (mantle; prompted if omitted)")
		.action(withLuauTypesCheck(deps, migrateCommand(deps)));

	prog.command("setup")
		.describe(
			"Write the @bedrock/config Luau types and add the @bedrock alias to the project's Luau config (.luaurc or .config.luau)",
		)
		.option(
			"--alias",
			"Alias to declare in .luaurc or .config.luau instead of bedrock (remembered)",
		)
		.option(
			"--types-path",
			"Where to write the types instead of .bedrock/config.luau (remembered)",
		)
		.option(
			"--check",
			"Exit non-zero when the Luau types are stale or missing, writing nothing",
		)
		.action(setupCommand(deps));

	registerImportCommand(prog, deps);
}

/**
 * Add `--allow-spend` to `bedrock deploy`, the one command that can pay for
 * badge creates, and to `bedrock diff`, which previews what it would pay.
 * `bedrock deploy` also takes `--confirm-no-badge`, which lets it pay again
 * for a badge an earlier paid create may have made.
 * @param name - The command being defined.
 * @param command - The sade instance positioned on that command.
 * @returns The same sade instance.
 */
function withSpendOption(name: string, command: Sade): Sade {
	const describe = ALLOW_SPEND_DESCRIBE[name];
	const spending = describe === undefined ? command : command.option("--allow-spend", describe);
	return name === "deploy"
		? spending.option(
				"--confirm-no-badge",
				"Confirm that a failed paid create made no badge for this badge key (repeat for multiple)",
			)
		: spending;
}

/**
 * Register the environment/config/credential flags shared by every
 * reconcile-style subcommand (`deploy`, `build`, `diff`, `provision`,
 * `publish`) onto the sade command the caller has just opened via
 * `prog.command(...).describe(...)`. Keeping the flag names and descriptions in
 * one place stops the registrations from drifting apart. `migrate` has its own
 * flag surface and is registered without this helper.
 * @param command - The sade instance positioned on the command being defined.
 * @returns The same sade instance so the caller can chain `.action(...)`.
 */
function withCommonOptions(command: Sade): Sade {
	return command
		.option("--env", "Target environment (repeat for multiple)")
		.option("--config", "Config file path (overrides discovery)")
		.option("--api-key", "Override the BEDROCK_API_KEY environment variable")
		.option("--github-token", "Override the BEDROCK_GITHUB_TOKEN environment variable")
		.option("--live", "Require the live check and an Open Cloud credential")
		.option("--no-live", "Disable the live check and compare against saved state")
		.option("--fail-on-out-of-band-edit", "Refuse before any operation when live edits exist")
		.option(...VERBOSE_OPTION);
}
