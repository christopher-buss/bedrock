import { fileURLToPath } from "node:url";
import { describe, it } from "vitest";

import { ENTRY_POINT_IGNORER } from "./stryker-ignore-entry-point.ts";
import { sharedStrykerConfig } from "./stryker.ts";

describe("sharedStrykerConfig", () => {
	it("should delete the sandbox even after a failed run", ({ expect }) => {
		expect.assertions(1);

		expect(sharedStrykerConfig.cleanTempDir).toBe("always");
	});

	it("should skip entry-point guards when mutating", ({ expect }) => {
		expect.assertions(2);

		const pluginPath = fileURLToPath(
			new URL("./stryker-ignore-entry-point.ts", import.meta.url),
		);

		expect(sharedStrykerConfig.plugins).toContain(pluginPath);
		expect(sharedStrykerConfig.ignorers).toStrictEqual([ENTRY_POINT_IGNORER]);
	});
});
