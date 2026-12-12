import { describe, it } from "vitest";

import { CREATE_OPERATION_LIMIT } from "#src/domains/universes/universes/operations";
import { perMinuteAllowance } from "./_helpers.ts";

describe("universe create rate limit", () => {
	it("should pace universe creates at the quota declared by Places_CreateUniverse", ({
		expect,
	}) => {
		expect.assertions(2);
		expect(CREATE_OPERATION_LIMIT.maxPerSecond).toBe(
			perMinuteAllowance("Places_CreateUniverse") / 60,
		);
		expect(CREATE_OPERATION_LIMIT.operationKey).toBe("universes.create");
	});
});
