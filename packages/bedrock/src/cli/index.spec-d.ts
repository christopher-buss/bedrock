import type { Sade } from "sade";
import { describe, expectTypeOf, it } from "vitest";

import type { PluginRegistry } from "../core/plugin-registry.ts";
import type { ProgressPort } from "../ports/progress-port.ts";
import type { buildStatePort } from "../shell/build-state-port.ts";
import type { deploy, provision, publish } from "../shell/deploy.ts";
import type { forceReleaseStateLockAsync } from "../shell/force-release-state-lock.ts";
import type { importItemsAsync } from "../shell/import-items.ts";
import type { loadProjectAsync } from "../shell/load-config.ts";
import type { migrateMantleState } from "../shell/migrate-mantle-state.ts";
import type { moveStateAsync } from "../shell/move-state.ts";
import type { previewDiffAsync } from "../shell/preview-diff.ts";
import type { discoverOverride } from "./discover-override.ts";
import type { ProgDeps as ProgDependencies } from "./index.ts";
import { createProg } from "./index.ts";
import type { MigratePromptPort } from "./migrate-prompt-port.ts";
import type { ClackPort } from "./render.ts";
import type { Spawner } from "./spawner.ts";

describe("ProgDeps shape", () => {
	it("should expose exactly the configured injection slots", () => {
		expectTypeOf<keyof ProgDependencies>().toEqualTypeOf<
			| "buildStatePort"
			| "clack"
			| "configLuauEditor"
			| "deploy"
			| "discoverOverride"
			| "exit"
			| "fetch"
			| "fileExists"
			| "forceReleaseStateLock"
			| "importItems"
			| "importPromptPort"
			| "loadProject"
			| "luauConfigSource"
			| "migrateMantleState"
			| "migratePromptPort"
			| "mkdir"
			| "moveState"
			| "plugins"
			| "previewDiff"
			| "progress"
			| "projectRoot"
			| "provision"
			| "publish"
			| "readFile"
			| "readOptionalTextFile"
			| "readTextFile"
			| "removeFile"
			| "rename"
			| "signals"
			| "spawner"
			| "warn"
			| "writeFile"
		>();
	});

	it("should mark every slot as optional so an empty deps object satisfies ProgDeps", () => {
		expectTypeOf<Record<string, never>>().toExtend<ProgDependencies>();
	});
});

describe("ProgDeps deploy/diff slots", () => {
	it("should accept the real deploy signature in the deploy slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["deploy"]>>().toEqualTypeOf<typeof deploy>();
	});

	it("should accept the real previewDiff signature in the previewDiff slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["previewDiff"]>>().toEqualTypeOf<
			typeof previewDiffAsync
		>();
	});

	it("should accept the real import signature in the importItems slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["importItems"]>>().toEqualTypeOf<
			typeof importItemsAsync
		>();
	});

	it("should accept the real force-release signature in the forceReleaseStateLock slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["forceReleaseStateLock"]>>().toEqualTypeOf<
			typeof forceReleaseStateLockAsync
		>();
	});

	it("should accept the real loadProject signature in the loadProject slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["loadProject"]>>().toEqualTypeOf<
			typeof loadProjectAsync
		>();
	});

	it("should accept the real move signature in the moveState slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["moveState"]>>().toEqualTypeOf<
			typeof moveStateAsync
		>();
	});

	it("should accept a plugin registry in the plugins slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["plugins"]>>().toEqualTypeOf<PluginRegistry>();
	});

	it("should accept the real provision signature in the provision slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["provision"]>>().toEqualTypeOf<
			typeof provision
		>();
	});

	it("should accept the real publish signature in the publish slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["publish"]>>().toEqualTypeOf<typeof publish>();
	});
});

describe("ProgDeps migrate slots", () => {
	it("should accept the real buildStatePort signature in the buildStatePort slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["buildStatePort"]>>().toEqualTypeOf<
			typeof buildStatePort
		>();
	});

	it("should accept the real migrateMantleState signature in the migrateMantleState slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["migrateMantleState"]>>().toEqualTypeOf<
			typeof migrateMantleState
		>();
	});

	it("should accept the MigratePromptPort interface in the migratePromptPort slot", () => {
		expectTypeOf<
			NonNullable<ProgDependencies["migratePromptPort"]>
		>().toEqualTypeOf<MigratePromptPort>();
	});

	it("should accept a (path, contents) writeFile signature in the writeFile slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["writeFile"]>>().toEqualTypeOf<
			(path: string, contents: string) => Promise<void>
		>();
	});

	it("should accept a (path) mkdir signature in the mkdir slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["mkdir"]>>().toEqualTypeOf<
			(path: string) => Promise<void>
		>();
	});
});

describe("ProgDeps render slots", () => {
	it("should accept the ClackPort interface in the clack slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["clack"]>>().toEqualTypeOf<ClackPort>();
	});

	it("should accept the ProgressPort interface in the progress slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["progress"]>>().toEqualTypeOf<ProgressPort>();
	});

	it("should accept a void-returning exit handle so test stubs can intercept termination", () => {
		expectTypeOf<NonNullable<ProgDependencies["exit"]>>().toEqualTypeOf<
			(code: number) => void
		>();
	});
});

describe("ProgDeps override slots", () => {
	it("should accept the discoverOverride signature in the discoverOverride slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["discoverOverride"]>>().toEqualTypeOf<
			typeof discoverOverride
		>();
	});

	it("should accept a string in the projectRoot slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["projectRoot"]>>().toEqualTypeOf<string>();
	});

	it("should accept the Spawner interface in the spawner slot", () => {
		expectTypeOf<NonNullable<ProgDependencies["spawner"]>>().toEqualTypeOf<Spawner>();
	});
});

describe(createProg, () => {
	it("should accept an optional ProgDeps argument and return a sade Sade instance", () => {
		expectTypeOf(createProg).parameter(0).toEqualTypeOf<ProgDependencies | undefined>();
		expectTypeOf<ReturnType<typeof createProg>>().toEqualTypeOf<Sade>();
	});
});
