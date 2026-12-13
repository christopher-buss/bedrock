import { assert, describe, it } from "vitest";

import { gamePassCurrent, placeCurrent, universeCurrent } from "#tests/helpers/resources";
import { asResourceKey, asRobloxAssetId } from "../types/ids.ts";
import { rebindCurrent } from "./rebind-current.ts";
import type { ResourceCurrentState } from "./resources.ts";

const PLACE_KEY = asResourceKey("start-place");
const UNIVERSE_KEY = asResourceKey("main");
const PASS_KEY = asResourceKey("vip-pass");

function gamePassWithoutIcon(): ResourceCurrentState<"gamePass"> {
	const { icon: _icon, iconFileHashes: _hashes, ...pass } = gamePassCurrent();
	return pass;
}

function rebound(
	declarations: Parameters<typeof rebindCurrent>[0],
	resources: ReadonlyArray<ResourceCurrentState>,
): ReadonlyArray<ResourceCurrentState> {
	const result = rebindCurrent(declarations, { orphanPolicy: "retire", resources });
	assert(result.success, JSON.stringify(result));
	return result.data.resources;
}

function unidentifiedPlace(key: string): ResourceCurrentState<"place"> {
	const { placeId: _placeId, ...place } = placeCurrent({ key: asResourceKey(key) });
	return place;
}

const SAVED_PLACE_ID = placeCurrent().placeId;

function provisionedUniverse(): ResourceCurrentState<"universe"> {
	const { universeId: _named, ...universe } = universeCurrent();
	return {
		...universe,
		outputs: { rootPlaceId: asRobloxAssetId("901"), universeId: asRobloxAssetId("900") },
	};
}

function provisionedRootPlace(): ResourceCurrentState<"place"> {
	return {
		...unidentifiedPlace("start"),
		outputs: { placeId: asRobloxAssetId("901"), versionNumber: undefined },
	};
}

describe(rebindCurrent, () => {
	it("should refuse to retire the root place of a provisioned universe still in config", ({
		expect,
	}) => {
		expect.hasAssertions();

		const result = rebindCurrent(
			[
				{ key: UNIVERSE_KEY, kind: "universe" },
				{ key: asResourceKey("start"), kind: "place", retired: true },
			],
			{ resources: [provisionedUniverse(), provisionedRootPlace()] },
		);

		expect(result).toMatchObject({
			err: { key: "start", kind: "retirementRejected" },
			success: false,
		});
	});

	it("should leave the root place of a provisioned universe that left config to the universe", ({
		expect,
	}) => {
		expect.hasAssertions();

		const result = rebindCurrent([{ key: PASS_KEY, kind: "gamePass" }], {
			orphanPolicy: "retire",
			resources: [provisionedUniverse(), provisionedRootPlace(), gamePassCurrent()],
		});

		expect(result).toMatchObject({
			data: { orphans: [{ kind: "universe" }, { key: "start", kind: "place" }] },
			success: true,
		});
	});

	it("should refuse to retire a provisioned universe while config still declares a place it tracks", ({
		expect,
	}) => {
		expect.hasAssertions();

		const result = rebindCurrent(
			[
				{ key: asResourceKey("start"), kind: "place" },
				{ key: asResourceKey("arena"), kind: "place" },
				{ key: asResourceKey("lobby"), kind: "place", retired: true },
			],
			{
				orphanPolicy: "retire",
				resources: [
					provisionedUniverse(),
					provisionedRootPlace(),
					unidentifiedPlace("arena"),
					unidentifiedPlace("lobby"),
				],
			},
		);

		expect(result).toStrictEqual({
			err: {
				key: UNIVERSE_KEY,
				kind: "retirementRejected",
				message:
					"Cannot retire universe 'main' while config still declares its places (start, arena). Remove those places from config, or retire them, then deploy again.",
			},
			success: false,
		});
	});

	it("should retire a provisioned universe once config declares no place State tracks", ({
		expect,
	}) => {
		expect.hasAssertions();

		const result = rebindCurrent(
			[
				{ key: asResourceKey("lobby"), kind: "place" },
				{ key: asResourceKey("old-pass"), kind: "place" },
				{ key: PASS_KEY, kind: "gamePass" },
			],
			{
				orphanPolicy: "retire",
				resources: [
					provisionedUniverse(),
					provisionedRootPlace(),
					gamePassCurrent(),
					gamePassCurrent({ key: asResourceKey("old-pass") }),
				],
			},
		);

		expect(result).toMatchObject({
			data: {
				orphans: [
					{ kind: "universe" },
					{ key: "start", kind: "place" },
					{ key: "old-pass", kind: "gamePass" },
				],
			},
			success: true,
		});
	});

	it("should not rebind a saved place without an ID to a new place entry without one", ({
		expect,
	}) => {
		expect.hasAssertions();

		const resources = rebound(
			[{ key: asResourceKey("new"), kind: "place" }],
			[unidentifiedPlace("old")],
		);

		expect(resources.map(({ key }) => key)).toStrictEqual(["old"]);
	});

	it("should retire a saved place without an ID while a place entry without one is declared", ({
		expect,
	}) => {
		expect.hasAssertions();

		const result = rebindCurrent(
			[
				{ key: asResourceKey("old"), kind: "place", retired: true },
				{ key: asResourceKey("new"), kind: "place" },
			],
			{ orphanPolicy: "retire", resources: [unidentifiedPlace("old")] },
		);

		expect(result.success).toBeTrue();
	});

	it("should give a place and a universe whose declarations set the icon to none an icon of undefined", ({
		expect,
	}) => {
		expect.hasAssertions();

		const resources = rebound(
			[
				{ key: PLACE_KEY, icon: undefined, kind: "place", placeId: SAVED_PLACE_ID },
				{ key: UNIVERSE_KEY, icon: undefined, kind: "universe" },
			],
			[placeCurrent(), universeCurrent()],
		);

		expect(resources).toStrictEqual([
			{ ...placeCurrent(), icon: undefined },
			{ ...universeCurrent(), icon: undefined },
		]);
	});

	it.for([
		{
			name: "declares no icon",
			declarations: [{ key: PLACE_KEY, kind: "place", placeId: SAVED_PLACE_ID }],
			saved: placeCurrent(),
		},
		{
			name: "declares an icon file",
			declarations: [
				{
					key: PLACE_KEY,
					icon: { "en-us": "icon.png" },
					kind: "place",
					placeId: SAVED_PLACE_ID,
				},
			],
			saved: placeCurrent(),
		},
		{
			name: "already records an icon",
			declarations: [
				{ key: PLACE_KEY, icon: undefined, kind: "place", placeId: SAVED_PLACE_ID },
			],
			saved: placeCurrent({ icon: { "en-us": "icon.png" } }),
		},
		{
			name: "is a game pass",
			declarations: [{ key: PASS_KEY, icon: undefined, kind: "gamePass" }],
			saved: gamePassWithoutIcon(),
		},
		{
			name: "matches only another kind or key that sets none",
			declarations: [
				{ key: PLACE_KEY, icon: undefined, kind: "universe" },
				{ key: asResourceKey("lobby"), icon: undefined, kind: "place" },
				{ key: PLACE_KEY, kind: "place", placeId: SAVED_PLACE_ID },
			],
			saved: placeCurrent(),
		},
	] as const)(
		"should keep the saved icon of a resource that $name",
		({ declarations, saved }, { expect }) => {
			expect.hasAssertions();

			expect(rebound(declarations, [saved])).toStrictEqual([saved]);
		},
	);
});

describe("orphan refusal message", () => {
	it("should tell the user to set orphans to retire for an orphaned universe", ({ expect }) => {
		expect.assertions(1);

		const result = rebindCurrent([], { resources: [provisionedUniverse()] });

		expect(result).toStrictEqual({
			err: {
				kind: "orphanRejected",
				message:
					'Unresolved orphans: universe:main. A universe entry takes no retired field: set orphans: "retire" to retire it.',
				orphans: [{ key: UNIVERSE_KEY, kind: "universe" }],
			},
			success: false,
		});
	});

	it("should name both remedies when a universe and another entry are orphaned", ({ expect }) => {
		expect.assertions(1);

		const result = rebindCurrent([], { resources: [provisionedUniverse(), gamePassCurrent()] });

		assert(!result.success);

		expect(result.err.message).toBe(
			`Unresolved orphans: universe:main, gamePass:${PASS_KEY}. Restore each other entry with retired: true to retire it, retired: "untrack" to stop managing it without changing Roblox, or movedFrom on its new entry to preserve its Roblox ID. A universe entry takes no retired field: set orphans: "retire" to retire it.`,
		);
	});
});
