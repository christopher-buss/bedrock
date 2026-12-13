import { describe, it } from "vitest";

import { gamePassCurrent, placeCurrent, universeCurrent } from "#tests/helpers/resources";
import { asResourceKey, asRobloxAssetId } from "../types/ids.ts";
import { rebindPlaceIds } from "./rebind-place-ids.ts";
import { type ResourceCurrentState, UNIVERSE_SINGLETON_KEY } from "./resources.ts";

const LOBBY = asResourceKey("lobby");

const adopted = placeCurrent({ key: LOBBY, placeId: asRobloxAssetId("11") });

function provisioned(placeId: string): ResourceCurrentState<"place"> {
	const { placeId: _adopted, ...place } = placeCurrent({
		key: LOBBY,
		outputs: { placeId: asRobloxAssetId(placeId), versionNumber: 1 },
	});
	return place;
}

describe(rebindPlaceIds, () => {
	it("should move the placeId of a saved place into Outputs when its declaration names none", ({
		expect,
	}) => {
		expect.assertions(1);

		const { placeId: _placeId, ...rest } = adopted;

		expect(rebindPlaceIds([{ key: LOBBY, kind: "place" }], [adopted])).toStrictEqual([
			{ ...rest, outputs: { placeId: "11", versionNumber: 1 } },
		]);
	});

	it.for([
		["names the same placeId", { key: LOBBY, kind: "place", placeId: "11" }],
		["is retired", { key: LOBBY, kind: "place", retired: true }],
		["is untracked", { key: LOBBY, kind: "place", retired: "untrack" }],
		["is another Key", { key: asResourceKey("arena"), kind: "place" }],
		["is another kind", { key: LOBBY, kind: "gamePass" }],
	] as const)("should keep a saved place whose declaration %s", ([, declaration], { expect }) => {
		expect.assertions(1);

		expect(rebindPlaceIds([declaration], [adopted])).toStrictEqual([adopted]);
	});

	it("should keep a provisioned place whose declaration names the tracked placeId", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(
			rebindPlaceIds([{ key: LOBBY, kind: "place", placeId: "777" }], [provisioned("777")]),
		).toStrictEqual([provisioned("777")]);
	});

	it("should refuse a provisioned place whose declaration names another placeId", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(
			rebindPlaceIds([{ key: LOBBY, kind: "place", placeId: "999" }], [provisioned("777")]),
		).toBe(
			"Place 'lobby' tracks place 777, which a deploy created, but config now names placeId 999. Remove the placeId to keep managing place 777. To manage place 999, import place 999 under its own Key, or rename this Key with movedFrom on a new entry so place 777 stays tracked there.",
		);
	});

	it("should refuse only against the declaration of the place's own Key and kind", ({
		expect,
	}) => {
		expect.assertions(1);

		const pass = gamePassCurrent({ key: LOBBY });

		expect(
			rebindPlaceIds(
				[
					{ key: asResourceKey("arena"), kind: "place", placeId: "999" },
					{ key: LOBBY, kind: "gamePass", placeId: "999" },
				],
				[pass, provisioned("777")],
			),
		).toStrictEqual([pass, provisioned("777")]);
	});

	it("should refuse a provisioned universe whose declaration names another universeId", ({
		expect,
	}) => {
		expect.assertions(1);

		const { universeId: _universeId, ...universe } = universeCurrent({
			outputs: { rootPlaceId: asRobloxAssetId("901"), universeId: asRobloxAssetId("900") },
		});

		expect(
			rebindPlaceIds(
				[{ key: UNIVERSE_SINGLETON_KEY, kind: "universe", universeId: "555" }],
				[universe],
			),
		).toBe(
			"The universe tracks universe 900, which a deploy created, but config now names universeId 555. Remove the universeId to keep managing universe 900. To manage universe 555, import universe 555 by naming its universeId in an Environment whose State tracks no universe.",
		);
	});

	it.for([
		["names the tracked universeId", "900"],
		["names no universeId", undefined],
	] as const)(
		"should keep a provisioned universe whose declaration %s",
		([, universeId], { expect }) => {
			expect.assertions(1);

			const universe = universeCurrent({
				outputs: {
					rootPlaceId: asRobloxAssetId("901"),
					universeId: asRobloxAssetId("900"),
				},
			});

			expect(
				rebindPlaceIds(
					[{ key: UNIVERSE_SINGLETON_KEY, kind: "universe", universeId }],
					[universe],
				),
			).toStrictEqual([universe]);
		},
	);

	it("should keep an adopted universe whose declaration names another universeId", ({
		expect,
	}) => {
		expect.assertions(1);

		const universe = universeCurrent();

		expect(
			rebindPlaceIds(
				[{ key: UNIVERSE_SINGLETON_KEY, kind: "universe", universeId: "555" }],
				[universe],
			),
		).toStrictEqual([universe]);
	});
});
