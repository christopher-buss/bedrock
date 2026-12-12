import { ApiError } from "@bedrock-rbx/ocale";

import { describe, it } from "vitest";

import { asResourceKey } from "../types/ids.ts";
import { unconfirmedPlaceMarker } from "./unconfirmed-paid-creates.ts";
import { UnconfirmedPlaceCreateError } from "./unconfirmed-place-create.ts";

const SENT_AT = "2026-12-12T10:00:00.000Z";

describe(UnconfirmedPlaceCreateError, () => {
	it("should keep the cause and tell the user to import the place, and mark its Key", ({
		expect,
	}) => {
		expect.assertions(4);

		const cause = new ApiError("HTTP 503", { statusCode: 503 });
		const err = new UnconfirmedPlaceCreateError(cause, {
			key: asResourceKey("lobby"),
			sentAt: SENT_AT,
		});

		expect(err.name).toBe("UnconfirmedPlaceCreateError");
		expect(err.cause).toBe(cause);
		expect(err.message).toBe(
			"the create of place 'lobby' ended without a known result (HTTP 503), so Roblox may have made the place; nothing was retried. If the place exists, import it; if it does not, remove place.lobby from config or give it a new Key",
		);
		expect(unconfirmedPlaceMarker(err)).toStrictEqual({
			key: "lobby",
			name: "lobby",
			kind: "place",
			sentAt: SENT_AT,
		});
	});
});
