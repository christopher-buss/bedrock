import {
	ApiError,
	NetworkError,
	OpenCloudError,
	RequestAbortedError,
	RequestDeadlineExceededError,
	UnexpectedResponseError,
} from "@bedrock-rbx/ocale";

import type { ResourceKey } from "../types/ids.ts";
import type { UnconfirmedPaidCreate } from "./state.ts";
import { findTransportCode } from "./transport-code.ts";

/**
 * A place create that ended without a known result: Roblox may have made the
 * place all the same. Bedrock never retries it, and records the Key so no
 * later Deploy creates the place again until the user resolves it.
 */
export class UnconfirmedPlaceCreateError extends OpenCloudError {
	/** Key of the place the create was for. */
	public readonly key: ResourceKey;
	public override readonly name: string = "UnconfirmedPlaceCreateError";
	/** When the create was sent, as an ISO 8601 timestamp. */
	public readonly sentAt: string;

	/**
	 * Wraps the failure that ended the place create.
	 *
	 * @param cause - Why the create ended without a known result.
	 * @param create - Key of the place and when the create was sent.
	 */
	constructor(
		cause: OpenCloudError,
		{ key, sentAt }: { readonly key: ResourceKey; readonly sentAt: string },
	) {
		super(
			`the create of place '${key}' ended without a known result (${cause.message}), so Roblox may have made the place; nothing was retried. If the place exists, import it; if it does not, remove place.${key} from config or give it a new Key`,
			{ cause },
		);
		this.key = key;
		this.sentAt = sentAt;
	}
}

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

/**
 * The **Unconfirmed paid create** marker that records a place create whose
 * outcome is unknown, so the next Deploy refuses to create the Key again.
 *
 * @param err - The unconfirmed place create.
 * @returns The marker to write to State.
 */
export function unconfirmedPlaceMarker(err: UnconfirmedPlaceCreateError): UnconfirmedPaidCreate {
	return { key: err.key, name: err.key, kind: "place", sentAt: err.sentAt };
}
