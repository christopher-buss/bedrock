import type { HttpResponse } from "../../../client/types.ts";
import { UnexpectedResponseError } from "../../../errors/unexpected-response.ts";
import { isDateTimeString } from "../../../internal/utils/is-date-time-string.ts";
import { isRecord } from "../../../internal/utils/is-record.ts";
import { toJsonDetails } from "../../../internal/utils/to-json-details.ts";
import type { Result } from "../../../types.ts";
import type { LuauExecutionTask, LuauExecutionTaskRef } from "./types.ts";
import type {
	LuauExecutionTaskErrorWire,
	LuauExecutionTaskOutputWire,
	LuauExecutionTaskWire,
} from "./wire.ts";

const MALFORMED_TASK_MESSAGE = "Malformed luau-execution-session-task response";

// Matches any of the four x-aep-resource path formats for a luau
// execution session task.
//
// Capture groups:
// 1. universeId
// 2. placeId
// 3. versionId (when `/versions/{v}/` segment is present, else undefined)
// 4. sessionId (when `/luau-execution-sessions/{s}/tasks/...` branch matched)
// 5. taskId (when `/luau-execution-sessions/.../tasks/{t}` branch matched)
// 6. taskId (when `/luau-execution-session-tasks/{t}` branch matched)
const PATH_PATTERN =
	/^universes\/(\d+)\/places\/(\d+)(?:\/versions\/(\d+))?(?:\/luau-execution-sessions\/([^/]+)\/tasks\/([^/]+)|\/luau-execution-session-tasks\/([^/]+))$/;

type InProgressWireState = Exclude<LuauExecutionTaskWire["state"], "COMPLETE" | "FAILED">;

interface ParseVariantArgs {
	readonly body: LuauExecutionTaskWire;
	readonly createdAt: Date | undefined;
	readonly ref: LuauExecutionTaskRef;
	readonly statusCode: number;
	readonly timeoutSeconds: number | undefined;
	readonly updatedAt: Date | undefined;
}

/**
 * Parses a successful Open Cloud `LuauExecutionSessionTask` response
 * body into the public {@link LuauExecutionTask} discriminated union.
 * Handles every supported task state (in-progress, COMPLETE, FAILED)
 * across all four x-aep-resource path shapes the server returns.
 *
 * @param response - The full {@link HttpResponse} from the Open Cloud
 *   API.
 * @returns A success result wrapping the parsed task, or an
 *   {@link UnexpectedResponseError} when the body or path do not match a
 *   supported shape.
 */
export function parseLuauExecutionTaskResponse({
	body,
	status: statusCode,
}: HttpResponse): Result<LuauExecutionTask, UnexpectedResponseError> {
	if (!isLuauExecutionTaskWire(body)) {
		return malformed(statusCode, body);
	}

	const ref = parseTaskRef(body.path);
	if (ref === undefined) {
		return malformed(statusCode, body);
	}

	const timeoutSeconds = parseTimeoutSeconds(body.timeout);
	const createdAt = parseOptionalDate(body.createTime);
	const updatedAt = parseOptionalDate(body.updateTime);

	if (body.state === "COMPLETE") {
		return parseCompleteTask({ body, createdAt, ref, statusCode, timeoutSeconds, updatedAt });
	}

	if (body.state === "FAILED") {
		return parseFailedTask({ body, createdAt, ref, statusCode, timeoutSeconds, updatedAt });
	}

	return parseInProgressTask({
		body,
		createdAt,
		ref,
		state: body.state,
		statusCode,
		timeoutSeconds,
		updatedAt,
	});
}

function isAcceptedWireState(state: unknown): state is LuauExecutionTaskWire["state"] {
	return (
		state === "STATE_UNSPECIFIED" ||
		state === "QUEUED" ||
		state === "PROCESSING" ||
		state === "CANCELLED" ||
		state === "COMPLETE" ||
		state === "FAILED"
	);
}

function isErrorWireCode(code: unknown): code is LuauExecutionTaskErrorWire["code"] {
	return (
		code === "ERROR_CODE_UNSPECIFIED" ||
		code === "SCRIPT_ERROR" ||
		code === "DEADLINE_EXCEEDED" ||
		code === "OUTPUT_SIZE_LIMIT_EXCEEDED" ||
		code === "INTERNAL_ERROR"
	);
}

function isErrorWire(value: unknown): value is LuauExecutionTaskErrorWire {
	return (
		isRecord(value) && isErrorWireCode(value["code"]) && typeof value["message"] === "string"
	);
}

function isOptionalErrorWire(value: unknown): value is LuauExecutionTaskErrorWire | undefined {
	return value === undefined || isErrorWire(value);
}

function isOutputWire(value: unknown): value is LuauExecutionTaskOutputWire {
	return isRecord(value) && Array.isArray(value["results"]);
}

function isOptionalOutputWire(value: unknown): value is LuauExecutionTaskOutputWire | undefined {
	return value === undefined || isOutputWire(value);
}

function isOptionalString(value: unknown): value is string | undefined {
	return value === undefined || typeof value === "string";
}

function isOptionalBoolean(value: unknown): value is boolean | undefined {
	return value === undefined || typeof value === "boolean";
}

function isOptionalDateTimeString(value: unknown): value is string | undefined {
	return value === undefined || isDateTimeString(value);
}

function isLuauExecutionTaskWire(body: unknown): body is LuauExecutionTaskWire {
	return (
		isRecord(body) &&
		typeof body["path"] === "string" &&
		isOptionalDateTimeString(body["createTime"]) &&
		isOptionalDateTimeString(body["updateTime"]) &&
		isAcceptedWireState(body["state"]) &&
		typeof body["user"] === "string" &&
		isOptionalOutputWire(body["output"]) &&
		isOptionalErrorWire(body["error"]) &&
		isOptionalDurationWire(body["timeout"]) &&
		isOptionalString(body["binaryInput"]) &&
		isOptionalBoolean(body["enableBinaryOutput"]) &&
		isOptionalString(body["binaryOutputUri"])
	);
}

function parseOptionalDate(value: string | undefined): Date | undefined {
	return value === undefined ? undefined : new Date(value);
}

const DURATION_PATTERN = /^(\d+(?:\.\d+)?)s$/;

function isOptionalDurationWire(value: unknown): value is string | undefined {
	return value === undefined || (typeof value === "string" && DURATION_PATTERN.test(value));
}

function parseTimeoutSeconds(value: string | undefined): number | undefined {
	const seconds = value === undefined ? undefined : DURATION_PATTERN.exec(value)?.[1];
	return seconds === undefined ? undefined : Number(seconds);
}

function malformed(
	statusCode: number,
	body: unknown,
): Result<LuauExecutionTask, UnexpectedResponseError> {
	return {
		err: new UnexpectedResponseError(MALFORMED_TASK_MESSAGE, {
			details: toJsonDetails(body),
			statusCode,
		}),
		success: false,
	};
}

function parseInProgressTask({
	body,
	createdAt,
	ref,
	state,
	timeoutSeconds,
	updatedAt,
}: ParseVariantArgs & { readonly state: InProgressWireState }): Result<
	LuauExecutionTask,
	UnexpectedResponseError
> {
	return {
		data: {
			binaryInput: body.binaryInput,
			binaryOutputUri: body.binaryOutputUri,
			createdAt,
			enableBinaryOutput: body.enableBinaryOutput,
			ref,
			state,
			timeoutSeconds,
			updatedAt,
			user: body.user,
		},
		success: true,
	};
}

function parseCompleteTask({
	body,
	createdAt,
	ref,
	statusCode,
	timeoutSeconds,
	updatedAt,
}: ParseVariantArgs): Result<LuauExecutionTask, UnexpectedResponseError> {
	if (body.output === undefined) {
		return malformed(statusCode, body);
	}

	return {
		data: {
			binaryInput: body.binaryInput,
			binaryOutputUri: body.binaryOutputUri,
			createdAt,
			enableBinaryOutput: body.enableBinaryOutput,
			output: { results: body.output.results },
			ref,
			state: "COMPLETE",
			timeoutSeconds,
			updatedAt,
			user: body.user,
		},
		success: true,
	};
}

function parseFailedTask({
	body,
	createdAt,
	ref,
	statusCode,
	timeoutSeconds,
	updatedAt,
}: ParseVariantArgs): Result<LuauExecutionTask, UnexpectedResponseError> {
	if (body.error === undefined) {
		return malformed(statusCode, body);
	}

	return {
		data: {
			binaryInput: body.binaryInput,
			binaryOutputUri: body.binaryOutputUri,
			createdAt,
			enableBinaryOutput: body.enableBinaryOutput,
			error: { code: body.error.code, message: body.error.message },
			ref,
			state: "FAILED",
			timeoutSeconds,
			updatedAt,
			user: body.user,
		},
		success: true,
	};
}

function parseTaskRef(path: string): LuauExecutionTaskRef | undefined {
	const match = PATH_PATTERN.exec(path);
	if (match === null) {
		return undefined;
	}

	const [, universeId, placeId, versionId, sessionId, sessionTaskId, plainTaskId] = match;
	const taskId = sessionTaskId ?? plainTaskId;
	// PATH_PATTERN always captures these; the check narrows their types.
	/* v8 ignore next */
	if (universeId === undefined || placeId === undefined || taskId === undefined) {
		return undefined;
	}

	return { placeId, sessionId, taskId, universeId, versionId };
}
