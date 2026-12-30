import type { Result } from "../../types.ts";

/**
 * Normalizes a caught value into an `Error`, wrapping non-Error throws.
 *
 * @param err - The caught value.
 * @returns The value itself when it is an `Error`, otherwise a wrapping `Error`.
 */
export function toError(err: unknown): Error {
	return err instanceof Error ? err : new Error(String(err));
}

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
