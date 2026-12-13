import {
	ApiError,
	NetworkError,
	type OpenCloudError,
	RequestAbortedError,
	RequestDeadlineExceededError,
	UnexpectedResponseError,
} from "@bedrock-rbx/ocale";

import { findTransportCode } from "./transport-code.ts";

/**
 * Transport codes that prove the request never left: the host name did not
 * resolve, or no connection to the host could be made.
 */
const PRE_SEND_CODES: ReadonlySet<string> = new Set([
	"EAI_AGAIN",
	"ECONNREFUSED",
	"EHOSTDOWN",
	"EHOSTUNREACH",
	"ENETUNREACH",
	"ENOTFOUND",
]);

/**
 * Whether a create failed in a way that leaves its outcome unknown: a server
 * error, a success reply whose body is malformed, a time limit that ran out,
 * an abort while the request was in flight, or a network error that does not
 * prove the request never left. Any other failure proves Roblox made nothing.
 *
 * @param err - Why the create failed.
 * @returns `true` when Roblox may have made the item.
 */
export function isUnknownCreateOutcome(err: OpenCloudError): boolean {
	if (err instanceof ApiError) {
		return err.statusCode >= 500 || err.unparsedBodyLength !== undefined;
	}

	if (err instanceof NetworkError) {
		const code = findTransportCode(err);
		return code === undefined || !PRE_SEND_CODES.has(code);
	}

	return (
		err instanceof RequestAbortedError ||
		err instanceof RequestDeadlineExceededError ||
		err instanceof UnexpectedResponseError
	);
}
