import { fromPartial } from "@total-typescript/shoehorn";

import { describe, it } from "vitest";

import {
	badgeCurrent,
	badgeDesired,
	gamePassCurrent,
	gamePassDesired,
	placeCurrent,
} from "#tests/helpers/resources";
import { asResourceKey } from "../types/ids.ts";
import type { Operation } from "./operations.ts";
import type { ResolvedConfig } from "./schema.ts";
import type { BedrockState, UnconfirmedPaidCreate } from "./state.ts";
import {
	blockingUnconfirmed,
	holdsPlace,
	settledUniverseMarkers,
	universeMarker,
	withoutClearedMarkers,
	withoutHeldCreates,
	withoutImported,
} from "./unconfirmed-paid-creates.ts";

const CONFIG = fromPartial<Pick<ResolvedConfig, "badges">>({ badges: { "a-badge": {} } });

function marker(key: string): UnconfirmedPaidCreate {
	return { key: asResourceKey(key), name: key, sentAt: "2026-11-14T15:30:00.000Z" };
}

function placeMarker(key: string): UnconfirmedPaidCreate {
	return { ...marker(key), kind: "place" };
}

const UNIVERSE_MARKER: UnconfirmedPaidCreate = { ...marker("main"), kind: "universe" };

function stateWith(markers?: ReadonlyArray<UnconfirmedPaidCreate>): BedrockState {
	return {
		environment: "production",
		resources: [],
		...(markers === undefined ? {} : { unconfirmedPaidCreates: markers }),
		version: 1,
	};
}

const LOBBY_PLACES = fromPartial<Pick<ResolvedConfig, "places">>({ places: { lobby: {} } });

describe(withoutClearedMarkers, () => {
	it("should drop the markers of the confirmed keys", ({ expect }) => {
		expect.assertions(1);

		const state = stateWith([marker("a-badge"), marker("b-badge")]);

		expect(
			withoutClearedMarkers(state, { config: {}, confirmNoBadge: ["a-badge"] }),
		).toStrictEqual(stateWith([marker("b-badge")]));
	});

	it("should keep the marker of a declared place whose Key is confirmed", ({ expect }) => {
		expect.assertions(1);

		const state = stateWith([placeMarker("lobby")]);

		expect(
			withoutClearedMarkers(state, { config: LOBBY_PLACES, confirmNoBadge: ["lobby"] }),
		).toStrictEqual(state);
	});

	it("should keep the universe marker when its Key is confirmed as a badge", ({ expect }) => {
		expect.assertions(1);

		const state = stateWith([UNIVERSE_MARKER]);

		expect(
			withoutClearedMarkers(state, { config: {}, confirmNoBadge: ["main"] }),
		).toStrictEqual(state);
	});

	it("should drop the marker of a place config no longer declares", ({ expect }) => {
		expect.assertions(1);

		const state = stateWith([placeMarker("lobby"), placeMarker("arena"), marker("arena")]);

		expect(withoutClearedMarkers(state, { config: LOBBY_PLACES })).toStrictEqual(
			stateWith([placeMarker("lobby"), marker("arena")]),
		);
	});

	it("should drop every place marker when config declares no places", ({ expect }) => {
		expect.assertions(1);

		expect(
			withoutClearedMarkers(stateWith([placeMarker("lobby")]), { config: {} }),
		).toStrictEqual(stateWith([]));
	});

	it.for([undefined, stateWith()])(
		"should return state without markers as is for %o",
		(state, { expect }) => {
			expect.assertions(1);

			expect(withoutClearedMarkers(state, { config: {}, confirmNoBadge: ["a-badge"] })).toBe(
				state,
			);
		},
	);
});

describe(blockingUnconfirmed, () => {
	it("should keep only the markers of declared badges", ({ expect }) => {
		expect.assertions(1);

		expect(
			blockingUnconfirmed(CONFIG, {
				unconfirmedPaidCreates: [marker("a-badge"), marker("gone")],
			}),
		).toStrictEqual([marker("a-badge")]);
	});

	it.for([{}, undefined])("should find nothing for %o", (state, { expect }) => {
		expect.assertions(1);

		expect(blockingUnconfirmed(CONFIG, state)).toStrictEqual([]);
	});

	it("should never keep the universe marker, even for a badge of its Key", ({ expect }) => {
		expect.assertions(1);

		expect(
			blockingUnconfirmed(
				fromPartial<Pick<ResolvedConfig, "badges" | "places">>({
					badges: { main: {} },
					places: { main: {} },
				}),
				{ unconfirmedPaidCreates: [UNIVERSE_MARKER] },
			),
		).toStrictEqual([]);
	});

	it("should keep a place marker only for a declared place", ({ expect }) => {
		expect.assertions(1);

		expect(
			blockingUnconfirmed(
				fromPartial<Pick<ResolvedConfig, "badges" | "places">>({
					badges: { lobby: {} },
					places: { arena: {} },
				}),
				{ unconfirmedPaidCreates: [placeMarker("lobby"), placeMarker("arena")] },
			),
		).toStrictEqual([placeMarker("arena")]);
	});

	it("should find nothing when the config declares no badges", ({ expect }) => {
		expect.assertions(1);

		expect(
			blockingUnconfirmed({}, { unconfirmedPaidCreates: [marker("a-badge")] }),
		).toStrictEqual([]);
	});
});

describe(withoutImported, () => {
	it("should drop the markers of imported badges only", ({ expect }) => {
		expect.assertions(1);

		const state = stateWith([marker("a-badge"), marker("vip")]);

		expect(
			withoutImported(state, [
				badgeCurrent({ key: asResourceKey("a-badge") }),
				gamePassCurrent({ key: asResourceKey("vip") }),
			]),
		).toStrictEqual(stateWith([marker("vip")]));
	});

	it("should drop the marker of an imported place, and keep a badge marker with its Key", ({
		expect,
	}) => {
		expect.assertions(1);

		const state = stateWith([placeMarker("lobby"), marker("lobby")]);

		expect(
			withoutImported(state, [placeCurrent({ key: asResourceKey("lobby") })]),
		).toStrictEqual(stateWith([marker("lobby")]));
	});

	it("should return state without markers as is", ({ expect }) => {
		expect.assertions(1);

		const state = stateWith();

		expect(withoutImported(state, [badgeCurrent()])).toBe(state);
	});
});

describe(holdsPlace, () => {
	it.for([
		[[marker("a-badge")], false],
		[[marker("a-badge"), placeMarker("lobby")], true],
	] as const)("should find a place in %o: %s", ([held, expected], { expect }) => {
		expect.assertions(1);

		expect(holdsPlace(held)).toBe(expected);
	});
});

describe(withoutHeldCreates, () => {
	it("should drop only the badge creates of held keys", ({ expect }) => {
		expect.assertions(1);

		const key = asResourceKey("a-badge");
		const held: Operation = { key, desired: badgeDesired({ key }), type: "create" };
		const free: Operation = {
			key: asResourceKey("b-badge"),
			desired: badgeDesired({ key: asResourceKey("b-badge") }),
			type: "create",
		};
		const pass: Operation = { key, desired: gamePassDesired({ key }), type: "create" };

		expect(withoutHeldCreates([held, free, pass], [marker("a-badge")])).toStrictEqual([
			free,
			pass,
		]);
	});
});

describe(universeMarker, () => {
	it("should find the universe marker among the markers of State", ({ expect }) => {
		expect.assertions(2);

		expect(universeMarker(stateWith([marker("a-badge"), UNIVERSE_MARKER]))).toStrictEqual(
			UNIVERSE_MARKER,
		);
		expect(universeMarker(stateWith([marker("main"), placeMarker("main")]))).toBeUndefined();
	});

	it("should find nothing in a State with no markers", ({ expect }) => {
		expect.assertions(2);

		expect(universeMarker(stateWith())).toBeUndefined();
		expect(universeMarker(undefined)).toBeUndefined();
	});
});

describe(settledUniverseMarkers, () => {
	it("should drop only the universe marker once the config names a universe ID", ({ expect }) => {
		expect.assertions(1);

		expect(
			settledUniverseMarkers(
				{ universe: { universeId: "900" } },
				{ unconfirmedPaidCreates: [marker("main"), UNIVERSE_MARKER, placeMarker("main")] },
			),
		).toStrictEqual([marker("main"), placeMarker("main")]);
	});

	it("should keep the universe marker while the config names no universe ID", ({ expect }) => {
		expect.assertions(3);

		const markers = [UNIVERSE_MARKER, placeMarker("main")];

		expect(settledUniverseMarkers({}, { unconfirmedPaidCreates: markers })).toStrictEqual(
			markers,
		);
		expect(
			settledUniverseMarkers({ universe: {} }, { unconfirmedPaidCreates: markers }),
		).toStrictEqual(markers);
		expect(
			settledUniverseMarkers({ universe: { universeId: "900" } }, undefined),
		).toStrictEqual([]);
	});
});
