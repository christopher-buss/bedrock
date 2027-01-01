import { rawText, sharedTsdownConfig } from "@bedrock-rbx/testing/tsdown";

import { defineConfig } from "tsdown";

export default defineConfig({
	...sharedTsdownConfig,
	copy: [{ from: "src/luau/config.luau", to: "dist/luau" }],
	entry: ["src/index.ts", "src/cli/run.ts", "src/config.ts"],
	exports: {
		...sharedTsdownConfig.exports,
		bin: {
			bedrock: "./src/cli/run.ts",
		},
	},
	plugins: [rawText],
});
