import {
	ApiError,
	NetworkError,
	OpenCloudError,
	RequestAbortedError,
	RequestDeadlineExceededError,
} from "@bedrock-rbx/ocale";

import { describe, it } from "vitest";

import { asResourceKey } from "../types/ids.ts";
import {
	isUnknownCreateOutcome,
	UnconfirmedPlaceCreateError,
	unconfirmedPlaceMarker,
} from "./unconfirmed-place-create.ts";

const SENT_AT = "2026-12-12T10:00:00.000Z";

describe(isUnknownCreateOutcome, () => {
	it.for([
		["a server error", new ApiError("HTTP 500", { statusCode: 500 }), true],
		["a client error", new ApiError("HTTP 499", { statusCode: 499 }), false],
		["an abort in flight", new RequestAbortedError("aborted"), true],
		[
			"a run deadline",
			new RequestDeadlineExceededError("late", { deadlineMs: 1, remainingMs: 0 }),
			true,
		],
		[
			"a time limit that ran out",
			new NetworkError("failed", {
				cause: new DOMException("The operation timed out.", "TimeoutError"),
			}),
			true,
		],
		["a network error before the send", new NetworkError("refused"), false],
		["a local failure", new OpenCloudError("bad input"), false],
	] as const)("should judge %s", ([, err, unknown], { expect }) => {
		expect.assertions(1);

		expect(isUnknownCreateOutcome(err)).toBe(unknown);
	});
});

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
