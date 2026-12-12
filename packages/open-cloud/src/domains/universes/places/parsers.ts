import type { HttpResponse } from "../../../client/types.ts";
import { UnexpectedResponseError } from "../../../errors/unexpected-response.ts";
import { isRecord } from "../../../internal/utils/is-record.ts";
import { toJsonDetails } from "../../../internal/utils/to-json-details.ts";
import type { Result } from "../../../types.ts";
import type { CreatedPlace, PlaceVersion } from "./types.ts";
import type { CreatedPlaceWire, PlaceVersionWire } from "./wire.ts";

const PUBLISH_MALFORMED = "Malformed publish response";
const CREATE_PLACE_MALFORMED = "Malformed create place response";

interface BodyFailure {
	readonly body: unknown;
	readonly message: string;
	readonly statusCode: number;
}

/**
 * Parses a successful publish-version response into the public
 * {@link PlaceVersion} shape. The Roblox endpoint sometimes returns the
 * JSON-shaped body under a `text/plain` `Content-Type`, so the body may
 * arrive either pre-decoded as a JSON object or still in its raw string
 * form; both are accepted here.
 *
 * @param response - The full {@link HttpResponse} from the Open Cloud API.
 * @returns A success result wrapping the parsed {@link PlaceVersion}, or
 *   an {@link UnexpectedResponseError} when the body is malformed or its
 *   `versionNumber` field is missing/wrong-typed.
 */
export function parsePublishResponse({
	body,
	status: statusCode,
}: HttpResponse): Result<PlaceVersion, UnexpectedResponseError> {
	const decodeResult = decodeBody({ body, message: PUBLISH_MALFORMED, statusCode });
	if (!decodeResult.success) {
		return decodeResult;
	}

	if (!isPlaceVersionWire(decodeResult.data)) {
		return malformed({ body, message: PUBLISH_MALFORMED, statusCode });
	}

	return {
		data: { versionNumber: decodeResult.data.versionNumber },
		success: true,
	};
}

/**
 * Parses a successful create-place response into the public
 * {@link CreatedPlace} shape, turning the wire integer ID into a string.
 * Like the publish route on the same host, the body may arrive as a
 * JSON string under `text/plain`.
 *
 * @param response - The full {@link HttpResponse} from the Open Cloud API.
 * @returns A success result wrapping the parsed {@link CreatedPlace}, or
 *   an {@link UnexpectedResponseError} when the body is malformed or its
 *   `placeId` is not a safe integer.
 */
export function parseCreatePlaceResponse({
	body,
	status: statusCode,
}: HttpResponse): Result<CreatedPlace, UnexpectedResponseError> {
	const decodeResult = decodeBody({ body, message: CREATE_PLACE_MALFORMED, statusCode });
	if (!decodeResult.success) {
		return decodeResult;
	}

	if (!isCreatedPlaceWire(decodeResult.data)) {
		return malformed({ body, message: CREATE_PLACE_MALFORMED, statusCode });
	}

	return { data: { placeId: String(decodeResult.data.placeId) }, success: true };
}

function malformed({
	body,
	message,
	statusCode,
}: BodyFailure): Result<never, UnexpectedResponseError> {
	return {
		err: new UnexpectedResponseError(message, { details: toJsonDetails(body), statusCode }),
		success: false,
	};
}

function decodeBody({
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

function isPlaceVersionWire(value: unknown): value is PlaceVersionWire {
	if (!isRecord(value)) {
		return false;
	}

	return typeof value["versionNumber"] === "number";
}

function isCreatedPlaceWire(value: unknown): value is CreatedPlaceWire {
	return isRecord(value) && Number.isSafeInteger(value["placeId"]);
}
