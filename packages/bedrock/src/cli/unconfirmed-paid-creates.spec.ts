import { describe, it } from "vitest";

import type { UnconfirmedPaidCreate } from "../core/state.ts";
import { asResourceKey } from "../types/ids.ts";
import { unconfirmedCreatesDetail } from "./unconfirmed-paid-creates.ts";

const SENT_AT = "2026-12-12T10:00:00.000Z";

const BADGE: UnconfirmedPaidCreate = { key: asResourceKey("a-badge"), name: "A", sentAt: SENT_AT };

function place(key: string): UnconfirmedPaidCreate {
	return { key: asResourceKey(key), name: key, kind: "place", sentAt: SENT_AT };
}

describe(unconfirmedCreatesDetail, () => {
	it("should tell the user to import a place a create may have made, or give its entry a new Key", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(unconfirmedCreatesDetail([place("lobby"), place("arena")])).toBe(
			`a create sent for place.lobby at ${SENT_AT} ended without a known result, so Roblox may have made the place. If it exists, import it; if it does not, remove place.lobby from config or give it a new Key. ` +
				`a create sent for place.arena at ${SENT_AT} ended without a known result, so Roblox may have made the place. If it exists, import it; if it does not, remove place.arena from config or give it a new Key`,
		);
	});

	it("should describe held badges first, then held places", ({ expect }) => {
		expect.assertions(1);

		expect(unconfirmedCreatesDetail([place("lobby"), BADGE])).toBe(
			`a paid create sent for badge.a-badge at ${SENT_AT} got a server error, so Roblox may have made the badge "A" and charged for it. If the badge exists, import it; if it does not, deploy again with --confirm-no-badge a-badge. ` +
				`a create sent for place.lobby at ${SENT_AT} ended without a known result, so Roblox may have made the place. If it exists, import it; if it does not, remove place.lobby from config or give it a new Key`,
		);
	});

	it("should tell the user to import a universe a create may have made by naming its universeId", ({
		expect,
	}) => {
		expect.assertions(1);

		const universe: UnconfirmedPaidCreate = {
			key: asResourceKey("main"),
			name: "main",
			kind: "universe",
			sentAt: SENT_AT,
		};

		expect(unconfirmedCreatesDetail([universe])).toBe(
			`a universe create sent at ${SENT_AT} ended without a known result, so Roblox may have made the universe. If it exists, import it: set universeId to its ID in config, and the startPlace entry takes its root place; if it does not, remove the universe marker from unconfirmedPaidCreates in State`,
		);
	});
});
