import { describe, it } from "vitest";

import { gamePassCurrent, placeCurrent, universeCurrent } from "#tests/helpers/resources";
import { asResourceKey, asRobloxAssetId } from "../types/ids.ts";
import { isRetiredStillLive, retiredPlaceName, retiredStaysLiveNote } from "./retired-place.ts";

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

	it("should keep a provisioned universe live", ({ expect }) => {
		expect.assertions(1);

		const { universeId: _named, ...fields } = universeCurrent();

		expect(
			isRetiredStillLive({
				...fields,
				outputs: {
					rootPlaceId: asRobloxAssetId("4711"),
					universeId: asRobloxAssetId("900"),
				},
			}),
		).toBeTrue();
	});

	it("should not keep an adopted universe live", ({ expect }) => {
		expect.assertions(1);
		expect(isRetiredStillLive(universeCurrent())).toBeFalse();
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

describe(retiredStaysLiveNote, () => {
	it("should name the universe for a retired universe", ({ expect }) => {
		expect.assertions(1);
		expect(retiredStaysLiveNote("universe")).toBe(
			"the universe stays live on Roblox: Open Cloud cannot delete it",
		);
	});

	it("should name the place for a retired place", ({ expect }) => {
		expect.assertions(1);
		expect(retiredStaysLiveNote("place")).toBe(
			"the place stays live on Roblox: Open Cloud cannot delete it",
		);
	});
});
