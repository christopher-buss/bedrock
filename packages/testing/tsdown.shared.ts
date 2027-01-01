import type { UserConfig } from "tsdown";

import { sortExports } from "./src/sort-exports.ts";

/** Build settings every published package's `tsdown.config.ts` extends. */
export const sharedTsdownConfig = {
	clean: true,
	dts: true,
	entry: ["src/index.ts"],
	exports: {
		customExports: sortExports,
		devExports: "source",
	},
	fixedExtension: true,
	format: ["esm"],
	publint: true,
	shims: true,
	sourcemap: true,
	tsconfig: "tsconfig.build.json",
	unused: { level: "error" },
} satisfies UserConfig;

export { rawText } from "./src/raw-text.ts";
export { sortExports } from "./src/sort-exports.ts";
