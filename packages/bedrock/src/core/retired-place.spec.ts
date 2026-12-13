import { describe, it } from "vitest";

import { gamePassCurrent, placeCurrent } from "#tests/helpers/resources";
import { asResourceKey, asRobloxAssetId } from "../types/ids.ts";
import { isRetiredStillLive, retiredPlaceName } from "./retired-place.ts";

const { placeId: _adopted, ...provisionedFields } = placeCurrent();
const PROVISIONED = {
	...provisionedFields,
	outputs: { placeId: asRobloxAssetId("4711"), versionNumber: 1 },
};

describe(isRetiredStillLive, () => {
	it("should keep a provisioned place live", ({ expect }) => {
		expect.assertions(1);
		expect(isRetiredStillLive(PROVISIONED)).toBeTrue();
	});

	it("should not keep an adopted place live", ({ expect }) => {
		expect.assertions(1);
		expect(isRetiredStillLive(placeCurrent())).toBeFalse();
	});

	it("should not keep a game pass live", ({ expect }) => {
		expect.assertions(1);
		expect(isRetiredStillLive(gamePassCurrent())).toBeFalse();
	});
});

describe(retiredPlaceName, () => {
	it("should name a retired place after its Key", ({ expect }) => {
		expect.assertions(1);
		expect(retiredPlaceName(asResourceKey("lobby"))).toBe("[Retired] lobby");
	});
});
