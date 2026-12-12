import {
	ApiError,
	NetworkError,
	type OpenCloudError,
	RequestAbortedError,
	RequestDeadlineExceededError,
} from "@bedrock-rbx/ocale";

import { isRequestTimeout } from "./transport-code.ts";

/**
 * Whether a create failed in a way that leaves its outcome unknown: a server
 * error, a time limit that ran out, or an abort while the request was in
 * flight. Any other failure proves Roblox made nothing.
 *
 * @param err - Why the create failed.
 * @returns `true` when Roblox may have made the item.
 */
export function isUnknownCreateOutcome(err: OpenCloudError): boolean {
	if (err instanceof ApiError) {
		return err.statusCode >= 500;
	}

	return (
		err instanceof RequestAbortedError ||
		err instanceof RequestDeadlineExceededError ||
		(err instanceof NetworkError && isRequestTimeout(err))
	);
}
