import { describe, it } from "vitest";

import { ApiError } from "../../errors/api-error.ts";
import { markServerRetryGuidance, RateLimitError } from "../../errors/rate-limit.ts";
import { rateLimitLockoutFromResult, rateLimitSampleFromResult } from "./rate-limit-observation.ts";

describe(rateLimitSampleFromResult, () => {
	it("should parse the headers of a successful response", ({ expect }) => {
		expect.assertions(1);

		const result = rateLimitSampleFromResult({
			data: {
				body: undefined,
				headers: { "x-ratelimit-remaining": "97", "x-ratelimit-reset": "23" },
				status: 200,
			},
			success: true,
		});

		expect(result).toStrictEqual({ remaining: 97, resetSeconds: 23 });
	});

	it("should return undefined for a success without rate-limit headers", ({ expect }) => {
		expect.assertions(1);

		const result = rateLimitSampleFromResult({
			data: { body: undefined, headers: {}, status: 200 },
			success: true,
		});

		expect(result).toBeUndefined();
	});

	it("should build a sample from a rate-limit error carrying remaining", ({ expect }) => {
		expect.assertions(1);

		const result = rateLimitSampleFromResult({
			err: markServerRetryGuidance(
				new RateLimitError("Rate limited", { remaining: 0, retryAfterSeconds: 22 }),
			),
			success: false,
		});

		expect(result).toStrictEqual({ isGuidedWait: true, remaining: 0, resetSeconds: 22 });
	});

	it("should carry the window capacity a rate-limit error's headers report", ({ expect }) => {
		expect.assertions(1);

		const result = rateLimitSampleFromResult({
			err: markServerRetryGuidance(
				new RateLimitError("Rate limited", {
					remaining: 0,
					responseHeaders: { "x-ratelimit-limit": "3, 3;w=1, 3;w=1" },
					retryAfterSeconds: 5,
				}),
			),
			success: false,
		});

		expect(result).toStrictEqual({
			isGuidedWait: true,
			remaining: 0,
			resetSeconds: 5,
			window: { capacity: 3, windowSeconds: 1 },
		});
	});

	it("should not hold later requests behind a 429 whose wait the SDK refuses", ({ expect }) => {
		expect.assertions(1);

		const result = rateLimitSampleFromResult({
			err: markServerRetryGuidance(
				new RateLimitError("Rate limited", { remaining: 0, retryAfterSeconds: 61 }),
			),
			success: false,
		});

		expect(result).toBeUndefined();
	});

	it("should hold later requests behind a 429 asking for exactly the longest wait", ({
		expect,
	}) => {
		expect.assertions(1);

		const result = rateLimitSampleFromResult({
			err: markServerRetryGuidance(
				new RateLimitError("Rate limited", { remaining: 0, retryAfterSeconds: 60 }),
			),
			success: false,
		});

		expect(result).toStrictEqual({ isGuidedWait: true, remaining: 0, resetSeconds: 60 });
	});

	it("should turn a short guided 429 with reported budget remaining into a budget wait", ({
		expect,
	}) => {
		expect.assertions(1);

		const result = rateLimitSampleFromResult({
			err: markServerRetryGuidance(
				new RateLimitError("Place capacity occupied", {
					remaining: 3,
					retryAfterSeconds: 5,
				}),
			),
			success: false,
		});

		expect(result).toStrictEqual({ isGuidedWait: true, remaining: 0, resetSeconds: 5 });
	});

	it("should turn a short guided 429 without remaining into a budget wait", ({ expect }) => {
		expect.assertions(1);

		const result = rateLimitSampleFromResult({
			err: markServerRetryGuidance(
				new RateLimitError("Rate limited", { retryAfterSeconds: 5 }),
			),
			success: false,
		});

		expect(result).toStrictEqual({ isGuidedWait: true, remaining: 0, resetSeconds: 5 });
	});

	it("should return undefined for an unguided rate-limit error with zero remaining", ({
		expect,
	}) => {
		expect.assertions(1);

		const result = rateLimitSampleFromResult({
			err: new RateLimitError("Rate limited", { remaining: 0, retryAfterSeconds: 0 }),
			success: false,
		});

		expect(result).toBeUndefined();
	});

	it("should return undefined for a non-rate-limit error", ({ expect }) => {
		expect.assertions(1);

		const result = rateLimitSampleFromResult({
			err: new ApiError("boom", { statusCode: 500 }),
			success: false,
		});

		expect(result).toBeUndefined();
	});
});

describe(rateLimitLockoutFromResult, () => {
	it("should return a guided 429 asking for more than 60 seconds", ({ expect }) => {
		expect.assertions(1);

		const err = new RateLimitError("Rate limited", { remaining: 3, retryAfterSeconds: 61 });

		expect(rateLimitLockoutFromResult({ err, success: false })).toBe(err);
	});

	it("should return undefined for a guided 429 asking for exactly 60 seconds", ({ expect }) => {
		expect.assertions(1);

		const err = new RateLimitError("Rate limited", { retryAfterSeconds: 60 });

		expect(rateLimitLockoutFromResult({ err, success: false })).toBeUndefined();
	});

	it("should return undefined for any other failure or a success", ({ expect }) => {
		expect.assertions(2);

		const failure = rateLimitLockoutFromResult({
			err: new ApiError("Server error", { statusCode: 500 }),
			success: false,
		});
		const success = rateLimitLockoutFromResult({
			data: { body: undefined, headers: {}, status: 200 },
			success: true,
		});

		expect(failure).toBeUndefined();
		expect(success).toBeUndefined();
	});
});
