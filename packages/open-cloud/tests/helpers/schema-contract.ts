import type { ErrorObject, ValidateFunction } from "ajv";
import { assert } from "vitest";

import type { HttpRequest, HttpResponse } from "#src/internal/http/types";
import { isRecord } from "#src/internal/utils/is-record";
import {
	getAjv,
	getOpenApiDocument,
	type OpenApiValidationMode,
} from "#tests/conformance/_helpers";
import { findOperation, type OperationMatch } from "./openapi-operations.ts";

const JSON_MEDIA_TYPE = "application/json";
const MULTIPART_MEDIA_TYPE = "multipart/form-data";
const CONTENT_DISPOSITION =
	/^content-disposition: form-data; name="([^"]*)"(?:; filename="([^"]*)")?/gim;
const BOUNDARY = /boundary=(\S+)/;

/**
 * Schema-validation mode for the fake HTTP client. `"strict"` (the
 * default) throws a contract error on the first violation so new
 * resource tests inherit protection automatically. `"warn"` records
 * violations on `fake.schemaViolations` without throwing, for
 * incremental hardening. `"off"` disables checks entirely; use it for
 * fake-mechanics tests that exercise synthetic URLs.
 *
 * In `"strict"` mode, a request-side violation throws before the
 * queued mock is consumed. A subsequent `request()` call will see
 * that same mock at the head of the queue, which matters for any
 * multi-request test that intentionally exercises a bad request.
 */
export type SchemaValidationMode = "off" | "strict" | "warn";

/**
 * A single schema violation surfaced by the fake under `"warn"` mode.
 */
export interface SchemaViolation {
	/** Which side of the exchange failed. */
	readonly direction: "request" | "response";
	/** Human-readable Ajv error messages, or a single reason string. */
	readonly errors: ReadonlyArray<string>;
	/** The HTTP method of the offending request. */
	readonly method: string;
	/** The matched OpenAPI path template, or `undefined` if none matched. */
	readonly pathTemplate: string | undefined;
	/** The concrete request URL. */
	readonly url: string;
}

/**
 * Thrown from the fake client under `"strict"` mode when an outbound
 * request or queued response diverges from the vendored OpenAPI spec.
 * The offending {@link SchemaViolation} is attached for assertion.
 */
export class FakeHttpClientContractError extends Error {
	public override readonly name: string = "FakeHttpClientContractError";
	public readonly violation: SchemaViolation;

	/**
	 * Builds a contract error from the violation it describes.
	 *
	 * @param violation - The schema violation to wrap.
	 */
	constructor(violation: SchemaViolation) {
		super(formatMessage(violation));
		this.violation = violation;
	}
}

/**
 * Validates an outbound request against the matched OpenAPI operation.
 * Currently covers JSON request bodies (`Record<string, unknown>`);
 * FormData bodies are covered by {@link validateMultipartContract} and
 * binary bodies are not validated.
 *
 * @param request - The outbound HTTP request.
 * @returns Violations found on the request side.
 */
export function validateRequestContract(request: HttpRequest): Array<SchemaViolation> {
	const match = findOperation(request.method, request.url);
	if (match === undefined) {
		return [noOperationViolation(request)];
	}

	if (!isRecord(request.body)) {
		return [];
	}

	const validator = getValidatorAt({
		keys: ["requestBody", "content", JSON_MEDIA_TYPE, "schema"],
		match,
		method: request.method.toLowerCase(),
		mode: "request",
	});
	return runValidator({ data: request.body, direction: "request", match, request, validator });
}

/**
 * Validates a `FormData` request body against the matched operation's
 * `multipart/form-data` schema. The body is encoded through a real
 * `Response`, so each part's `filename` is what the runtime sends. Only
 * the header section of each part is read, so field text that looks
 * like a header is not taken as a part. A
 * `format: binary` part must carry a filename, any other part must not,
 * and every part must be declared by the schema. Returns no violations
 * when no operation matches (see {@link validateRequestContract}) or the
 * operation declares no multipart body.
 *
 * @param request - The outbound HTTP request.
 * @param body - The request's `FormData` body.
 * @returns Violations found in the encoded parts.
 */
export async function validateMultipartContract(
	request: HttpRequest,
	body: FormData,
): Promise<Array<SchemaViolation>> {
	const match = findOperation(request.method, request.url);
	const properties = match === undefined ? undefined : multipartProperties(match);
	if (match === undefined || properties === undefined) {
		return [];
	}

	const response = new Response(body);
	const boundary = BOUNDARY.exec(String(response.headers.get("content-type")));
	assert(boundary !== null);
	const encoded = await response.text();
	const errors = encoded
		.split(`--${boundary[1]}`)
		.slice(1, -1)
		.flatMap((part) => {
			return [...part.slice(0, part.indexOf("\r\n\r\n")).matchAll(CONTENT_DISPOSITION)];
		})
		.map(([, name = "", filename = ""]) => partError(properties, { name, filename }))
		.filter((error) => error !== undefined);
	if (errors.length === 0) {
		return [];
	}

	return [
		violationAt({
			direction: "request",
			errors,
			pathTemplate: match.pathTemplate,
			request,
		}),
	];
}

/**
 * Validates a queued response body against the matched OpenAPI
 * operation's response schema for the response status code (falling
 * back to `default`). If no operation matches the request URL, an
 * empty array is returned and no violation is raised; the request
 * side (via {@link validateRequestContract}) is expected to have
 * caught that case first.
 *
 * @param request - The outbound request the response answers.
 * @param response - The response being validated.
 * @returns Violations found on the response side.
 */
export function validateResponseContract(
	request: HttpRequest,
	response: HttpResponse,
): Array<SchemaViolation> {
	const match = findOperation(request.method, request.url);
	if (match === undefined) {
		return [];
	}

	const validator = pickResponseValidator({
		match,
		method: request.method.toLowerCase(),
		status: response.status,
	});
	return runValidator({
		data: response.body,
		direction: "response",
		match,
		request,
		validator,
	});
}

function formatMessage(violation: SchemaViolation): string {
	const where = violation.pathTemplate ?? "no matching path";
	const head = `${violation.direction} contract violated: ${violation.method} ${where}`;
	return `${head} - ${violation.errors.join("; ")}`;
}

function encodeJsonPointerSegment(segment: string): string {
	return segment.replaceAll("~", "~0").replaceAll("/", "~1");
}

function getValidatorAt(options: {
	readonly keys: ReadonlyArray<string>;
	readonly match: OperationMatch;
	readonly method: string;
	readonly mode: OpenApiValidationMode;
}): undefined | ValidateFunction {
	const segments = ["paths", options.match.pathTemplate, options.method, ...options.keys].map(
		encodeJsonPointerSegment,
	);
	const pointer = `roblox-openapi#/${segments.join("/")}`;
	return getAjv(options.mode).getSchema(pointer);
}

function violationAt(options: {
	readonly direction: "request" | "response";
	readonly errors: ReadonlyArray<string>;
	readonly pathTemplate: string;
	readonly request: HttpRequest;
}): SchemaViolation {
	return {
		direction: options.direction,
		errors: options.errors,
		method: options.request.method,
		pathTemplate: options.pathTemplate,
		url: options.request.url,
	};
}

function formatError(error: ErrorObject): string {
	const path = error.instancePath === "" ? "(root)" : error.instancePath;
	return `${path} ${error.message ?? "validation failed"}`;
}

function runValidator(options: {
	readonly data: unknown;
	readonly direction: "request" | "response";
	readonly match: OperationMatch;
	readonly request: HttpRequest;
	readonly validator: undefined | ValidateFunction;
}): Array<SchemaViolation> {
	if (options.validator === undefined) {
		return [];
	}

	if (options.validator(options.data)) {
		return [];
	}

	return [
		violationAt({
			direction: options.direction,
			errors: (options.validator.errors ?? []).map(formatError),
			pathTemplate: options.match.pathTemplate,
			request: options.request,
		}),
	];
}

function noOperationViolation(request: HttpRequest): SchemaViolation {
	return {
		direction: "request",
		errors: [`no operation matches ${request.method} ${request.url}`],
		method: request.method,
		pathTemplate: undefined,
		url: request.url,
	};
}

function resolveSchema(node: unknown): unknown {
	if (!isRecord(node) || typeof node["$ref"] !== "string") {
		return node;
	}

	const { components } = getOpenApiDocument();
	assert(isRecord(components) && isRecord(components["schemas"]));
	return components["schemas"][node["$ref"].replace("#/components/schemas/", "")];
}

function multipartProperties(match: OperationMatch): Readonly<Record<string, unknown>> | undefined {
	const { requestBody } = match.operation;
	const content = isRecord(requestBody) ? requestBody["content"] : undefined;
	const media = isRecord(content) ? content[MULTIPART_MEDIA_TYPE] : undefined;
	if (!isRecord(media)) {
		return undefined;
	}

	const schema = resolveSchema(media["schema"]);
	assert(isRecord(schema) && isRecord(schema["properties"]));
	return schema["properties"];
}

function isBinary(property: unknown): boolean {
	const schema = resolveSchema(property);
	assert(isRecord(schema));
	return (
		schema["format"] === "binary" || (schema["type"] === "array" && isBinary(schema["items"]))
	);
}

function partError(
	properties: Readonly<Record<string, unknown>>,
	{ name, filename }: { readonly filename: string; readonly name: string },
): string | undefined {
	if (!Object.hasOwn(properties, name)) {
		return `part "${name}" is not declared by the multipart schema`;
	}

	const binary = isBinary(properties[name]);
	if (binary && filename === "") {
		return `part "${name}" is a file (format: binary) but has no filename`;
	}

	if (!binary && filename !== "") {
		return `part "${name}" is a field but is encoded as a file with filename "${filename}"`;
	}

	return undefined;
}

function pickResponseValidator(options: {
	readonly match: OperationMatch;
	readonly method: string;
	readonly status: number;
}): undefined | ValidateFunction {
	const { match, method } = options;
	return (
		getValidatorAt({
			keys: ["responses", String(options.status), "content", JSON_MEDIA_TYPE, "schema"],
			match,
			method,
			mode: "response",
		}) ??
		getValidatorAt({
			keys: ["responses", "default", "content", JSON_MEDIA_TYPE, "schema"],
			match,
			method,
			mode: "response",
		})
	);
}
