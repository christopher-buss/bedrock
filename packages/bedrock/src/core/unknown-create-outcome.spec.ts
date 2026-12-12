import {
	ApiError,
	NetworkError,
	OpenCloudError,
	RequestAbortedError,
	RequestDeadlineExceededError,
} from "@bedrock-rbx/ocale";

import { describe, it } from "vitest";

import { isUnknownCreateOutcome } from "./unknown-create-outcome.ts";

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
