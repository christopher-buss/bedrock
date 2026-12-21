import type { PartialStrykerOptions } from "@stryker-mutator/api/core";

import { fileURLToPath } from "node:url";

import { ENTRY_POINT_IGNORER } from "./stryker-ignore-entry-point.ts";

const PRELOAD_PATH = fileURLToPath(new URL("./stryker-bun-preload.ts", import.meta.url));
const ENTRY_POINT_IGNORER_PATH = fileURLToPath(
	new URL("./stryker-ignore-entry-point.ts", import.meta.url),
);

interface TypescriptCheckerPluginOptions {
	typescriptChecker: {
		prioritizePerformanceOverAccuracy: boolean;
	};
}

export const sharedStrykerConfig = {
	checkerNodeArgs: ["--require", PRELOAD_PATH],
	checkers: ["typescript"],
	// A sandbox left by a failed run gets collected by `vp test` in the package.
	cleanTempDir: "always",
	coverageAnalysis: "perTest",
	// Entry files keep process wiring in `if (import.meta.main)`.
	ignorers: [ENTRY_POINT_IGNORER],
	ignoreStatic: true,
	incremental: true,
	incrementalFile: "reports/stryker-incremental.json",
	mutate: ["src/**/*.ts", "!src/**/*.d.ts", "!src/**/*.spec.ts", "!src/**/*.spec-d.ts"],
	plugins: [
		"@stryker-mutator/typescript-checker",
		"@stryker-mutator/vitest-runner",
		ENTRY_POINT_IGNORER_PATH,
	],
	reporters: ["html", "clear-text", "progress"],
	testRunner: "vitest",
	testRunnerNodeArgs: ["--conditions", "source", "--require", PRELOAD_PATH],
	thresholds: {
		break: 100,
		high: 100,
		low: 100,
	},
	tsconfigFile: "tsconfig.json",
	typescriptChecker: {
		prioritizePerformanceOverAccuracy: true,
	},
} satisfies PartialStrykerOptions & TypescriptCheckerPluginOptions;
