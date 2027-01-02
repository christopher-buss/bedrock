import { defineConfig } from "vitest/config";

import { sharedConfig } from "./vitest.shared.ts";

function inEveryPackage(globs: ReadonlyArray<string>): Array<string> {
	return globs.map((glob) => `packages/*/${glob}`);
}

export default defineConfig({
	...sharedConfig,
	test: {
		...sharedConfig.test,
		coverage: {
			exclude: inEveryPackage(sharedConfig.test.coverage.exclude),
			include: inEveryPackage(sharedConfig.test.coverage.include),
			provider: sharedConfig.test.coverage.provider,
			reporter: ["text", "json", "html", "lcov"],
			thresholds: sharedConfig.test.coverage.thresholds,
		},
		projects: ["packages/*", "apps/*"],
	},
});
