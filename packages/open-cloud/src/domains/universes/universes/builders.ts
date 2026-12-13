import type { HttpRequest } from "../../../client/types.ts";
import type { ValidationError } from "../../../errors/validation.ts";
import { parsePositiveIntegerIds } from "../../../internal/utils/positive-integer-id.ts";
import type { Result } from "../../../types.ts";
import type { CreateUniverseParameters } from "./types.ts";

const CREATE_UNIVERSE_PATH = "/universes/v1/universes/create";

/**
 * Builds a `POST` request for the Open Cloud "create universe" endpoint.
 * The owning group travels as the `groupId` query parameter; the template
 * place ID travels as a JSON integer and is left out of the body when the
 * caller omits it.
 *
 * @param parameters - The owning group, the template place to copy, and
 *   whether to publish it.
 * @returns A success result wrapping the request, or a
 *   {@link ValidationError} when `templatePlaceId` is not a positive
 *   integer ID.
 */
export function buildCreateUniverseRequest({
	groupId,
	isPublish,
	templatePlaceId,
}: CreateUniverseParameters): Result<HttpRequest, ValidationError> {
	const template = parsePositiveIntegerIds(
		templatePlaceId === undefined ? [] : [templatePlaceId],
		{
			code: "invalid_place_id",
			field: "templatePlaceId",
		},
	);
	if (!template.success) {
		return template;
	}

	const [templateId] = template.data;
	const query = groupId === undefined ? "" : `?groupId=${encodeURIComponent(groupId)}`;
	return {
		data: {
			body: {
				...(isPublish === undefined ? {} : { isPublish }),
				...(templateId === undefined ? {} : { templatePlaceId: templateId }),
			},
			headers: { "content-type": "application/json" },
			method: "POST",
			url: `${CREATE_UNIVERSE_PATH}${query}`,
		},
		success: true,
	};
}
