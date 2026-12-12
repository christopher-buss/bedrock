import { UnexpectedResponseError } from "../../errors/unexpected-response.ts";
import { toJsonDetails } from "../../internal/utils/to-json-details.ts";
import type { Result } from "../../types.ts";

/**
 * A response body plus the context needed to report it as malformed.
 */
export interface BodyFailure {
	/** The raw response body. */
	readonly body: unknown;
	/** Message for the {@link UnexpectedResponseError}, naming the route. */
	readonly message: string;
	/** HTTP status of the response. */
	readonly statusCode: number;
}

/**
 * Decodes a `/universes/v1` response body. This host sometimes serves a
 * JSON body under `text/plain`, so a string body is parsed as JSON and any
 * other body is returned as-is.
 *
 * @param failure - The body and the context to report a parse failure with.
 * @returns The decoded body, or an {@link UnexpectedResponseError} when a
 *   string body is not valid JSON.
 */
export function decodeBody({
	body,
	message,
	statusCode,
}: BodyFailure): Result<unknown, UnexpectedResponseError> {
	if (typeof body !== "string") {
		return { data: body, success: true };
	}

	try {
		return { data: JSON.parse(body), success: true };
	} catch (err) {
		return {
			err: new UnexpectedResponseError(message, { cause: err, details: body, statusCode }),
			success: false,
		};
	}
}

/**
 * Reports a decoded body that does not match the route's wire shape.
 *
 * @param failure - The body and the context to report it with.
 * @returns A failed {@link Result} carrying an {@link UnexpectedResponseError}.
 */
export function malformed({
	body,
	message,
	statusCode,
}: BodyFailure): Result<never, UnexpectedResponseError> {
	return {
		err: new UnexpectedResponseError(message, { details: toJsonDetails(body), statusCode }),
		success: false,
	};
}
