import type { HttpRequest } from "../../../client/types.ts";
import { ValidationError } from "../../../errors/validation.ts";
import { parsePositiveIntegerIds } from "../../../internal/utils/positive-integer-id.ts";
import type { Result } from "../../../types.ts";
import { matchesSignature, RBXL_SIGNATURE, RBXLX_SIGNATURE } from "./signatures.ts";
import type { CreatePlaceParameters, PublishParameters } from "./types.ts";

/**
 * Whether a publish call writes a live (`Published`) or draft (`Saved`)
 * version. Surfaces only as the `versionType` query string on the
 * underlying HTTP request.
 */
type VersionType = "Published" | "Saved";

const CONTENT_TYPE_BY_FORMAT: Readonly<Record<PublishParameters["format"], string>> = {
	rbxl: "application/octet-stream",
	rbxlx: "application/xml",
};

/**
 * Builds a `POST` request for the Open Cloud "publish place version"
 * endpoint. Performs two local validations before producing any
 * {@link HttpRequest}: a non-empty body check and a magic-byte check
 * that the bytes' actual format matches `parameters.format`.
 *
 * @param parameters - Universe and place identifiers, the place file
 *   bytes, and the declared `format` of those bytes.
 * @param versionType - `"Published"` for `publish()`, `"Saved"` for
 *   `save()`; baked into the `?versionType=` query string.
 * @returns A success result wrapping the request on success, or a
 *   {@link ValidationError} when the body is empty or its magic bytes
 *   disagree with `parameters.format`.
 */
export function buildPublishRequest(
	{ body, format, placeId, universeId }: PublishParameters,
	versionType: VersionType,
): Result<HttpRequest, ValidationError> {
	const validationError = validateBody(body, format);
	if (validationError !== undefined) {
		return { err: validationError, success: false };
	}

	return {
		data: {
			body,
			headers: { "content-type": CONTENT_TYPE_BY_FORMAT[format] },
			method: "POST",
			url: `/universes/v1/${universeId}/places/${placeId}/versions?versionType=${versionType}`,
		},
		success: true,
	};
}

/**
 * Builds a `POST` request for the Open Cloud "create place" endpoint. The
 * template place ID travels as a JSON integer, as the route's schema
 * declares; it is left out of the body when the caller omits it.
 *
 * @param parameters - The receiving universe, the template place to copy,
 *   and whether to copy its latest saved version.
 * @returns A success result wrapping the request, or a
 *   {@link ValidationError} when `templatePlaceId` is not a positive
 *   integer ID.
 */
export function buildCreatePlaceRequest({
	anyLatestVersion,
	templatePlaceId,
	universeId,
}: CreatePlaceParameters): Result<HttpRequest, ValidationError> {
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
	return {
		data: {
			body: {
				...(anyLatestVersion === undefined ? {} : { anyLatestVersion }),
				...(templateId === undefined ? {} : { templatePlaceId: templateId }),
			},
			headers: { "content-type": "application/json" },
			method: "POST",
			url: `/universes/v1/user/universes/${universeId}/places`,
		},
		success: true,
	};
}

/**
 * Checks a place body against the format its caller declared: non-empty, and
 * carrying the magic bytes of `format`. Emptiness is checked first so a
 * zero-byte body reports `empty_body` rather than a signature mismatch.
 *
 * @param body - The raw place file bytes.
 * @param format - The format the caller declared the bytes to be in.
 * @returns The {@link ValidationError} to fail with, or `undefined` when the
 *   body is usable.
 */
function validateBody(
	body: PublishParameters["body"],
	format: PublishParameters["format"],
): undefined | ValidationError {
	if (body.length === 0) {
		return new ValidationError("Place body is empty", { code: "empty_body" });
	}

	const expectedSignature = format === "rbxl" ? RBXL_SIGNATURE : RBXLX_SIGNATURE;
	if (!matchesSignature(body, expectedSignature)) {
		return new ValidationError(`Place body does not match the declared "${format}" format`, {
			code: "format_mismatch",
		});
	}

	return undefined;
}
