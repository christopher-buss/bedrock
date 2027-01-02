import { sharedConfig, tierProjects } from "@bedrock-rbx/bedrock/vitest.shared.ts";

export default {
	...sharedConfig,
	test: {
		...sharedConfig.test,
		projects: tierProjects([
			"src/lute.spec.ts",
			"src/raw-text.spec.ts",
			"src/stryker-bun.spec.ts",
			"src/stryker-diff.spec.ts",
			"src/stryker-prepare.spec.ts",
			"src/stryker-resize.spec.ts",
			"src/stryker-support-shell.spec.ts",
		]),
	},
};
