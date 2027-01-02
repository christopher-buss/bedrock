import { sharedConfig, tierProjects } from "@bedrock-rbx/bedrock/vitest.shared.ts";

export default {
	...sharedConfig,
	test: {
		...sharedConfig.test,
		projects: tierProjects(["src/git-exec.spec.ts", "src/meta.composite-actions.spec.ts"]),
	},
};
