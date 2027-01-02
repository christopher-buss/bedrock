import type { Result } from "../../types.ts";

/**
 * Wraps a promise into a {@link Result}, catching rejections.
 *
 * @template T - The resolved value type.
 * @param promise - The promise to wrap.
 * @returns A Result containing the resolved value or the rejection error.
 */
export async function tryCatchAsync<T>(promise: Promise<T>): Promise<Result<T>> {
	try {
		const data = await promise;
		return { data, success: true };
	} catch (err) {
		return { err: toError(err), success: false };
	}
}

/**
 * Runs a function into a {@link Result}, catching what it throws. The
 * synchronous sibling of {@link tryCatchAsync}.
 *
 * @template T - The return type.
 * @param run - The function to run.
 * @returns A Result containing the return value or the thrown error.
 */
export function tryCatch<T>(run: () => T): Result<T> {
	try {
		return { data: run(), success: true };
	} catch (err) {
		return { err: toError(err), success: false };
	}
}

function toError(err: unknown): Error {
	return err instanceof Error ? err : new Error(String(err));
}
