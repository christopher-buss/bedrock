import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const RAW_SUFFIX = "?raw";

registerHooks({
	// eslint-disable-next-line better-max-params/better-max-params -- signature is fixed by the Node module hooks API (url, context, nextLoad).
	load(url, context, nextLoad) {
		if (!url.endsWith(RAW_SUFFIX)) {
			return nextLoad(url, context);
		}

		const text = readFileSync(fileURLToPath(url.slice(0, -RAW_SUFFIX.length)), "utf8");
		return {
			format: "module",
			shortCircuit: true,
			source: `export default ${JSON.stringify(text)};`,
		};
	},
});
