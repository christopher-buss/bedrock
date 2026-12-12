import { describe, it } from "vitest";

import { asResourceKey, asRobloxAssetId } from "../types/ids.ts";
import type { PlaceDesiredInput } from "./flatten.ts";
import { isProvisionedBuildablePlace } from "./provisioned-place.ts";

const LOBBY: PlaceDesiredInput = {
	key: asResourceKey("lobby"),
	description: undefined,
	displayName: undefined,
	filePath: "places/lobby.rbxl",
	kind: "place",
	serverSize: undefined,
};

describe(isProvisionedBuildablePlace, () => {
	it("should return true for a place with a filePath that names no placeId", ({ expect }) => {
		expect.assertions(1);

		expect(isProvisionedBuildablePlace(LOBBY)).toBeTrue();
	});

	it("should return false for an adopted place", ({ expect }) => {
		expect.assertions(1);

		expect(
			isProvisionedBuildablePlace({ ...LOBBY, placeId: asRobloxAssetId("4711") }),
		).toBeFalse();
	});

	it("should return false for a config-only place", ({ expect }) => {
		expect.assertions(1);

		expect(isProvisionedBuildablePlace({ ...LOBBY, filePath: undefined })).toBeFalse();
	});

	it("should return false for a retired place", ({ expect }) => {
		expect.assertions(1);

		expect(
			isProvisionedBuildablePlace({ key: LOBBY.key, kind: "place", retired: true }),
		).toBeFalse();
	});

	it("should return false for a game pass", ({ expect }) => {
		expect.assertions(1);

		expect(
			isProvisionedBuildablePlace({
				key: asResourceKey("vip-pass"),
				name: "VIP Pass",
				description: "Grants VIP perks.",
				kind: "gamePass",
				price: 500,
			}),
		).toBeFalse();
	});
});
