import {
	ApiError,
	NetworkError,
	OpenCloudError,
	RequestAbortedError,
	RequestDeadlineExceededError,
	UnexpectedResponseError,
} from "@bedrock-rbx/ocale";

import { describe, it } from "vitest";

import { isUnknownCreateOutcome } from "./unknown-create-outcome.ts";

const PRE_SEND_CODES = [
	"ENOTFOUND",
	"EAI_AGAIN",
	"ECONNREFUSED",
	"ENETUNREACH",
	"EHOSTDOWN",
	"EHOSTUNREACH",
] as const;

function withCode(code: string): Error {
	return Object.assign(new Error(code), { code });
}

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
		[
			"a success reply whose body would not parse",
			new ApiError("bad body", { statusCode: 200, unparsedBodyLength: 3 }),
			true,
		],
		[
			"a success reply of the wrong shape",
			new UnexpectedResponseError("Malformed place response", { statusCode: 200 }),
			true,
		],
		["a network error with no code", new NetworkError("failed"), true],
		[
			"a connection reset after the send",
			new NetworkError("failed", { cause: withCode("ECONNRESET") }),
			true,
		],
		...PRE_SEND_CODES.map((code) => {
			return [
				`a network error before the send (${code})`,
				new NetworkError("failed", { cause: withCode(code) }),
				false,
			] as const;
		}),
		["a local failure", new OpenCloudError("bad input"), false],
	] as const)("should judge %s", ([, err, unknown], { expect }) => {
		expect.assertions(1);

		expect(isUnknownCreateOutcome(err)).toBe(unknown);
	});
});
