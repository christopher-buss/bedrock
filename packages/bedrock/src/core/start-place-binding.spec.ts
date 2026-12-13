import { describe, it } from "vitest";

import { placeCurrent } from "#tests/helpers/resources";
import { asResourceKey, asRobloxAssetId } from "../types/ids.ts";
import type { ResolvedConfig } from "./schema.ts";
import { bindStartPlace, startPlaceStub, unboundStartPlaceKey } from "./start-place-binding.ts";

const ROOT_PLACE_ID = asRobloxAssetId("901");
const START = asResourceKey("start");

function configWith(start: Record<string, unknown>, startPlace?: string): ResolvedConfig {
	return {
		environments: { production: {} },
		places: { start },
		universe: { universeId: "900", ...(startPlace === undefined ? {} : { startPlace }) },
	};
}

describe(unboundStartPlaceKey, () => {
	it("should name the start place entry that names no placeId", ({ expect }) => {
		expect.assertions(1);

		expect(unboundStartPlaceKey(configWith({ displayName: "Start" }, "start"))).toBe("start");
	});

	it("should name nothing when the start place entry names its placeId", ({ expect }) => {
		expect.assertions(1);

		expect(unboundStartPlaceKey(configWith({ placeId: "4711" }, "start"))).toBeUndefined();
	});

	it("should name nothing when the universe names no start place", ({ expect }) => {
		expect.assertions(1);

		expect(unboundStartPlaceKey(configWith({}))).toBeUndefined();
	});

	it("should name nothing when the config has no universe", ({ expect }) => {
		expect.assertions(1);

		expect(unboundStartPlaceKey({ environments: {} })).toBeUndefined();
	});
});

describe(bindStartPlace, () => {
	it("should bind the start place Key to the root place when State tracks neither", ({
		expect,
	}) => {
		expect.assertions(1);

		const other = placeCurrent({ key: asResourceKey("lobby") });

		expect(bindStartPlace([other], { key: START, rootPlaceId: ROOT_PLACE_ID })).toStrictEqual({
			key: START,
			description: undefined,
			displayName: undefined,
			fileHash: undefined,
			filePath: undefined,
			kind: "place",
			outputs: { placeId: ROOT_PLACE_ID, versionNumber: undefined },
			serverSize: undefined,
		});
	});

	it("should bind nothing when State already tracks a place under the Key", ({ expect }) => {
		expect.assertions(1);

		const tracked = placeCurrent({ key: START });

		expect(
			bindStartPlace([tracked], { key: START, rootPlaceId: ROOT_PLACE_ID }),
		).toBeUndefined();
	});

	it("should bind nothing when State tracks the root place under another Key", ({ expect }) => {
		expect.assertions(1);

		const root = startPlaceStub(asResourceKey("old-start"), ROOT_PLACE_ID);

		expect(bindStartPlace([root], { key: START, rootPlaceId: ROOT_PLACE_ID })).toBeUndefined();
	});
});
