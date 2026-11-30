/**
 * A rate-limit policy: how many requests the server grants per fixed window.
 */
export interface RateLimitWindow {
	/** Requests granted per window, a positive integer. */
	readonly capacity: number;
	/** Length of the window in seconds. */
	readonly windowSeconds: number;
}

/**
 * A point-in-time rate-limit budget reading parsed from Roblox Open Cloud
 * response headers. Both fields are non-negative integers.
 */
export interface RateLimitSample {
	/**
	 * `true` when the reading came from a 429's guided wait: the server asked
	 * for that wait alone, so the first send once it ends is not spaced.
	 */
	readonly isGuidedWait?: boolean;
	/**
	 * Requests still allowed in the current window (the most-constrained one).
	 */
	readonly remaining: number;
	/** Seconds until the most-constrained window resets to full. */
	readonly resetSeconds: number;
	/**
	 * Requests the server grants per window, read from `x-ratelimit-limit`.
	 * Absent when that header carries no usable policy.
	 */
	readonly window?: RateLimitWindow;
}

const LIMIT_POLICY_PATTERN = /^(\d+);w=(\d+)$/;

const NON_NEGATIVE_INTEGER_PATTERN = /^\d+$/;

/**
 * Reduces a comma-separated rate-limit header value (e.g. `"0, 70000"`) to a
 * single non-negative integer via `combine`. Tokens are trimmed; blank,
 * fractional, negative, and non-finite tokens are dropped so a stray value
 * cannot corrupt the result. Returns `undefined` when the header is absent or
 * has no valid tokens.
 *
 * @param headerValue - The raw header value, or `undefined` if missing.
 * @param combine - Pairwise reducer, `Math.min` for remaining, `Math.max` for reset.
 * @returns The reduced value, or `undefined`.
 */
export function reduceRateLimitTokens(
	headerValue: string | undefined,
	combine: (a: number, b: number) => number,
): number | undefined {
	if (headerValue === undefined) {
		return undefined;
	}

	const tokens = headerValue
		.split(",")
		.map((part) => part.trim())
		.filter((part) => NON_NEGATIVE_INTEGER_PATTERN.test(part))
		.map((part) => Number(part))
		.filter((value) => Number.isInteger(value));
	if (tokens.length === 0) {
		return undefined;
	}

	return tokens.reduce(combine);
}

/**
 * Attaches the window capacity an `x-ratelimit-limit` header reports to a
 * sample, leaving the sample as is when the header has no usable policy.
 *
 * @param sample - The budget reading to extend.
 * @param limitHeader - The raw limit header, or `undefined` if missing.
 * @returns The sample, with `window` set when the header reports one.
 */
export function withReportedWindow(
	sample: RateLimitSample,
	limitHeader: string | undefined,
): RateLimitSample {
	const window = parseRateLimitWindow(limitHeader);
	return window === undefined ? sample : { ...sample, window };
}

/**
 * Parses the `x-ratelimit-remaining` and `x-ratelimit-reset` response headers
 * into a {@link RateLimitSample}. Each header may carry a comma-separated list
 * of per-window values; `remaining` takes the smallest (most constrained) and
 * `resetSeconds` takes the largest (longest wait). Returns `undefined` when
 * either header is missing or has no valid non-negative integer tokens, so a
 * caller can fall back to static pacing.
 *
 * @param headers - Response headers with lowercased keys.
 * @returns The parsed sample, or `undefined` when the budget cannot be read.
 */
export function parseRateLimitHeaders(
	headers: Readonly<Record<string, string>>,
): RateLimitSample | undefined {
	const remaining = reduceRateLimitTokens(headers["x-ratelimit-remaining"], (a, b) => {
		return Math.min(a, b);
	});
	const resetSeconds = reduceRateLimitTokens(headers["x-ratelimit-reset"], (a, b) => {
		return Math.max(a, b);
	});
	if (remaining === undefined || resetSeconds === undefined) {
		return undefined;
	}

	return withReportedWindow({ remaining, resetSeconds }, headers["x-ratelimit-limit"]);
}

function isPositiveSafeInteger(value: number): boolean {
	return Number.isSafeInteger(value) && value > 0;
}

function rate({ capacity, windowSeconds }: RateLimitWindow): number {
	return capacity / windowSeconds;
}

/**
 * Parses the `<capacity>;w=<seconds>` policies of an `x-ratelimit-limit`
 * header (e.g. `"3, 3;w=1, 3;w=1"`). Bare tokens, which name no window, are
 * skipped, as are policies whose values are zero or too large to be exact
 * integers. When several policies are listed the one with the lowest sustained
 * rate wins, since pacing to it keeps every other policy satisfied too; among
 * equally slow policies the shorter window wins, as it allows the smaller
 * burst.
 *
 * @param headerValue - The raw limit header, or `undefined` if missing.
 * @returns The slowest policy, or `undefined` when none is usable.
 */
function parseRateLimitWindow(headerValue: string | undefined): RateLimitWindow | undefined {
	if (headerValue === undefined) {
		return undefined;
	}

	return headerValue
		.split(",")
		.map((part) => LIMIT_POLICY_PATTERN.exec(part.trim()))
		.filter((match) => match !== null)
		.map((match) => {
			return { capacity: Number(match[1]), windowSeconds: Number(match[2]) };
		})
		.filter(({ capacity, windowSeconds }) => {
			return isPositiveSafeInteger(capacity) && isPositiveSafeInteger(windowSeconds);
		})
		.toSorted((a, b) => rate(a) - rate(b) || a.windowSeconds - b.windowSeconds)[0];
}
