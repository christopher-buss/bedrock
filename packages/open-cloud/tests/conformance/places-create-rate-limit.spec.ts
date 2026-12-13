import { describe, it } from "vitest";

import { CREATE_PLACE_OPERATION_LIMIT } from "#src/domains/universes/places/operations";
import { perMinuteAllowance } from "./_helpers.ts";

describe("place create rate limit", () => {
	it("should pace place creates at the quota declared by Places_CreatePlaceUserAuth", ({
		expect,
	}) => {
		expect.assertions(2);
		expect(CREATE_PLACE_OPERATION_LIMIT.maxPerSecond).toBe(
			perMinuteAllowance("Places_CreatePlaceUserAuth") / 60,
		);
		expect(CREATE_PLACE_OPERATION_LIMIT.operationKey).toBe("places.create");
	});
});
