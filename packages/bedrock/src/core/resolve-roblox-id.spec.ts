import { describe, it } from "vitest";

import { placeCurrent } from "#tests/helpers/resources";
import { asResourceKey, asRobloxAssetId } from "../types/ids.ts";
import { resolvePlaceId, resolveUniverseId, savedPlaceId } from "./resolve-roblox-id.ts";

const rootPlaceId = asRobloxAssetId("100");

describe(resolvePlaceId, () => {
	it("should return the Desired state ID even when Outputs hold another ID", ({ expect }) => {
		expect.assertions(1);

		const placeId = resolvePlaceId(
			{ placeId: asRobloxAssetId("1") },
			{ outputs: { placeId: asRobloxAssetId("2"), versionNumber: 3 } },
		);

		expect(placeId).toBe("1");
	});

	it("should return the Outputs ID when Desired state names no ID", ({ expect }) => {
		expect.assertions(1);

		const placeId = resolvePlaceId(
			{ placeId: undefined },
			{ outputs: { placeId: asRobloxAssetId("2"), versionNumber: 3 } },
		);

		expect(placeId).toBe("2");
	});

	it("should return the Outputs ID when there is no Desired state", ({ expect }) => {
		expect.assertions(1);

		const placeId = resolvePlaceId(undefined, {
			outputs: { placeId: asRobloxAssetId("2"), versionNumber: 3 },
		});

		expect(placeId).toBe("2");
	});

	it("should return undefined when neither Desired state nor Outputs hold an ID", ({
		expect,
	}) => {
		expect.assertions(2);

		expect(resolvePlaceId({}, { outputs: { versionNumber: undefined } })).toBeUndefined();
		expect(resolvePlaceId({}, undefined)).toBeUndefined();
	});
});

describe(resolveUniverseId, () => {
	it("should return the Desired state ID even when Outputs hold another ID", ({ expect }) => {
		expect.assertions(1);

		const universeId = resolveUniverseId(
			{ universeId: asRobloxAssetId("1") },
			{ outputs: { rootPlaceId, universeId: asRobloxAssetId("2") } },
		);

		expect(universeId).toBe("1");
	});

	it("should return the Outputs ID when Desired state names no ID", ({ expect }) => {
		expect.assertions(1);

		const universeId = resolveUniverseId(
			{ universeId: undefined },
			{ outputs: { rootPlaceId, universeId: asRobloxAssetId("2") } },
		);

		expect(universeId).toBe("2");
	});

	it("should return the Outputs ID when there is no Desired state", ({ expect }) => {
		expect.assertions(1);

		const universeId = resolveUniverseId(undefined, {
			outputs: { rootPlaceId, universeId: asRobloxAssetId("2") },
		});

		expect(universeId).toBe("2");
	});

	it("should return undefined when neither Desired state nor Outputs hold an ID", ({
		expect,
	}) => {
		expect.assertions(2);

		expect(resolveUniverseId({}, { outputs: { rootPlaceId } })).toBeUndefined();
		expect(resolveUniverseId({}, undefined)).toBeUndefined();
	});
});

describe(savedPlaceId, () => {
	it.for([
		["an adopted place", { placeId: asRobloxAssetId("1") }, { versionNumber: 3 }],
		["a provisioned place", {}, { placeId: asRobloxAssetId("1"), versionNumber: 3 }],
	] as const)("should return the ID State records for %s", ([, fields, outputs], { expect }) => {
		expect.assertions(1);

		const { placeId: _placeId, ...place } = placeCurrent();

		expect(savedPlaceId({ ...place, ...fields, outputs })).toBe("1");
	});

	it("should throw naming the Key when State records no place ID", ({ expect }) => {
		expect.assertions(1);

		const { placeId: _placeId, ...place } = placeCurrent({ key: asResourceKey("lobby") });

		expect(() => savedPlaceId(place)).toThrow("State records no Roblox ID for place 'lobby'");
	});
});
