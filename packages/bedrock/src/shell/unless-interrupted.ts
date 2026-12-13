import { RequestAbortedError, type Result } from "@bedrock-rbx/ocale";

import type { UniverseProvisionFailedError } from "./provision-universe.ts";

/**
 * Hand out what sends the universe create, unless an **Interrupt** stopped
 * the run: then no create is sent.
 *
 * @template T - What sends the create.
 * @param stop - Aborts at the Interrupt, if the run can be interrupted.
 * @param creator - What sends the create.
 * @returns `creator`, or the refusal once the Interrupt came.
 */
export function unlessInterrupted<T>(
	stop: AbortSignal | undefined,
	creator: T,
): Result<T, UniverseProvisionFailedError> {
	if (stop?.aborted === true) {
		return {
			err: {
				cause: new RequestAbortedError("Interrupted before the universe create was sent"),
				kind: "universeProvisionFailed",
			},
			success: false,
		};
	}

	return { data: creator, success: true };
}
