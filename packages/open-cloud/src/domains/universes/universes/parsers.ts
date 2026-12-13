import type { HttpResponse } from "../../../client/types.ts";
import type { UnexpectedResponseError } from "../../../errors/unexpected-response.ts";
import { isRecord } from "../../../internal/utils/is-record.ts";
import type { Result } from "../../../types.ts";
import { decodeBody, malformed } from "../decode-body.ts";
import type { CreatedUniverse } from "./types.ts";
import type { CreatedUniverseWire } from "./wire.ts";

const CREATE_UNIVERSE_MALFORMED = "Malformed create universe response";

/**
 * Parses a successful create-universe response into the public
 * {@link CreatedUniverse} shape, turning the wire integer IDs into strings.
 * Like other routes on the same host, the body may arrive as a JSON string
 * under `text/plain`.
 *
 * @param response - The full {@link HttpResponse} from the Open Cloud API.
 * @returns A success result wrapping the parsed {@link CreatedUniverse}, or
 *   an {@link UnexpectedResponseError} when the body is malformed or an ID
 *   is not a safe integer.
 */
export function parseCreateUniverseResponse({
	body,
	status: statusCode,
}: HttpResponse): Result<CreatedUniverse, UnexpectedResponseError> {
	const decodeResult = decodeBody({ body, message: CREATE_UNIVERSE_MALFORMED, statusCode });
	if (!decodeResult.success) {
		return decodeResult;
	}

	if (!isCreatedUniverseWire(decodeResult.data)) {
		return malformed({ body, message: CREATE_UNIVERSE_MALFORMED, statusCode });
	}

	const { rootPlaceId, universeId } = decodeResult.data;
	return {
		data: { rootPlaceId: String(rootPlaceId), universeId: String(universeId) },
		success: true,
	};
}

function isCreatedUniverseWire(value: unknown): value is CreatedUniverseWire {
	return (
		isRecord(value) &&
		Number.isSafeInteger(value["universeId"]) &&
		Number.isSafeInteger(value["rootPlaceId"])
	);
}
