import { sharedConfig } from "@bedrock-rbx/bedrock/vitest.shared.ts";

import { mergeConfig } from "vitest/config";

export default mergeConfig(sharedConfig, {
	test: {
		include: ["src/**/*.spec.ts"],
	},
});
