import { sharedConfig } from "@bedrock-rbx/bedrock/vitest.shared.ts";

import { mergeConfig } from "vitest/config";

export default mergeConfig(sharedConfig, {
	test: {
		coverage: {
			exclude: [...sharedConfig.test.coverage.exclude, "src/cli/run.ts"],
		},
	},
});
