import { describe, it } from "vitest";

import { sharedStrykerConfig } from "./stryker.ts";

describe("sharedStrykerConfig", () => {
	it("should delete the sandbox even after a failed run", ({ expect }) => {
		expect.assertions(1);

		expect(sharedStrykerConfig.cleanTempDir).toBe("always");
	});
});
