import { assert, describe, it } from "vitest";

import { UnexpectedResponseError } from "../../../errors/unexpected-response.ts";
import { parseLuauExecutionTaskResponse } from "./parsers.ts";

function validInProgressBody(
	overrides: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
	return {
		createTime: "2026-01-01T00:00:00Z",
		path: "universes/123/places/456/luau-execution-session-tasks/task-1",
		state: "QUEUED",
		updateTime: "2026-01-01T00:00:30Z",
		user: "user-1",
		...overrides,
	};
}

const REQUIRED_STRING_FIELDS = ["path", "state", "user"] as const;
const OPTIONAL_STRING_FIELDS = ["createTime", "updateTime"] as const;
const ALL_STRING_FIELDS = [...REQUIRED_STRING_FIELDS, ...OPTIONAL_STRING_FIELDS] as const;

describe(parseLuauExecutionTaskResponse, () => {
	it.for(["STATE_UNSPECIFIED", "QUEUED", "PROCESSING", "CANCELLED"] as const)(
		"should parse %s wire state into an in-progress LuauExecutionTask",
		(state, { expect }) => {
			expect.assertions(5);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({ state }),
				headers: {},
				status: 200,
			});

			assert(result.success);

			expect(result.data.state).toBe(state);
			expect(result.data.ref).toStrictEqual({
				placeId: "456",
				sessionId: undefined,
				taskId: "task-1",
				universeId: "123",
				versionId: undefined,
			});
			expect(result.data.createdAt).toStrictEqual(new Date("2026-01-01T00:00:00Z"));
			expect(result.data.updatedAt).toStrictEqual(new Date("2026-01-01T00:00:30Z"));
			expect(result.data.user).toBe("user-1");
		},
	);

	describe("with state COMPLETE", () => {
		it("should parse a COMPLETE state with output.results into a CompleteTask", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({
					output: { results: ["hello", 42, true] },
					state: "COMPLETE",
				}),
				headers: {},
				status: 200,
			});

			assert(result.success);
			assert(result.data.state === "COMPLETE");

			expect(result.data.state).toBe("COMPLETE");
			expect(result.data.output.results).toStrictEqual(["hello", 42, true]);
		});

		it("should reject a COMPLETE response that is missing the output field", ({ expect }) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({ state: "COMPLETE" }),
				headers: {},
				status: 200,
			});

			assert(!result.success);

			expect(result.err).toBeInstanceOf(UnexpectedResponseError);
		});

		it("should reject a COMPLETE response whose output.results is not an array", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({
					output: { results: "not-an-array" },
					state: "COMPLETE",
				}),
				headers: {},
				status: 200,
			});

			assert(!result.success);

			expect(result.err).toBeInstanceOf(UnexpectedResponseError);
		});

		it("should reject a COMPLETE response whose output is not a record", ({ expect }) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({ output: 123, state: "COMPLETE" }),
				headers: {},
				status: 200,
			});

			assert(!result.success);

			expect(result.err).toBeInstanceOf(UnexpectedResponseError);
		});
	});

	describe("with state FAILED", () => {
		it.for([
			"ERROR_CODE_UNSPECIFIED",
			"DEADLINE_EXCEEDED",
			"INTERNAL_ERROR",
			"OUTPUT_SIZE_LIMIT_EXCEEDED",
			"SCRIPT_ERROR",
		] as const)("should parse a FAILED task whose error.code is %s", (code, { expect }) => {
			expect.assertions(3);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({
					error: { code, message: "the script blew up" },
					state: "FAILED",
				}),
				headers: {},
				status: 200,
			});

			assert(result.success);
			assert(result.data.state === "FAILED");

			expect(result.data.state).toBe("FAILED");
			expect(result.data.error.code).toBe(code);
			expect(result.data.error.message).toBe("the script blew up");
		});

		it("should reject a FAILED response that is missing the error field", ({ expect }) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({ state: "FAILED" }),
				headers: {},
				status: 200,
			});

			assert(!result.success);

			expect(result.err).toBeInstanceOf(UnexpectedResponseError);
		});

		it("should reject a FAILED response whose error.message is not a string", ({ expect }) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({
					error: { code: "SCRIPT_ERROR", message: 42 },
					state: "FAILED",
				}),
				headers: {},
				status: 200,
			});

			assert(!result.success);

			expect(result.err).toBeInstanceOf(UnexpectedResponseError);
		});
	});

	describe("timeout roundtrip", () => {
		it.for([
			["60s", 60],
			["300s", 300],
			["5.500s", 5.5],
			["0.25s", 0.25],
		] as const)(
			"should convert wire timeout %s to timeoutSeconds %d",
			([timeout, seconds], { expect }) => {
				expect.assertions(1);

				const result = parseLuauExecutionTaskResponse({
					body: validInProgressBody({ timeout }),
					headers: {},
					status: 200,
				});

				assert(result.success);

				expect(result.data.timeoutSeconds).toBe(seconds);
			},
		);

		it("should surface timeoutSeconds as undefined when wire timeout is absent", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody(),
				headers: {},
				status: 200,
			});

			assert(result.success);

			expect(result.data.timeoutSeconds).toBeUndefined();
		});

		it.for(["300", "5", "PT5S", "5m", "abc", "", "5.s", ".5s", "5.5", " 5s", "5s "] as const)(
			"should reject a body whose wire timeout %s is not in <decimal>s form",
			(timeout, { expect }) => {
				expect.assertions(1);

				const result = parseLuauExecutionTaskResponse({
					body: validInProgressBody({ timeout }),
					headers: {},
					status: 200,
				});

				assert(!result.success);

				expect(result.err).toBeInstanceOf(UnexpectedResponseError);
			},
		);

		it("should reject a body whose wire timeout is not a string", ({ expect }) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({ timeout: 300 }),
				headers: {},
				status: 200,
			});

			assert(!result.success);

			expect(result.err).toBeInstanceOf(UnexpectedResponseError);
		});
	});

	describe("optional timestamps", () => {
		it.for(OPTIONAL_STRING_FIELDS)(
			"should accept a body without %s and parse it without failing",
			(field, { expect }) => {
				expect.assertions(1);

				const { [field]: _omitted, ...body } = validInProgressBody();
				const result = parseLuauExecutionTaskResponse({ body, headers: {}, status: 200 });

				expect(result.success).toBeTrue();
			},
		);

		it("should surface createdAt as undefined when wire createTime is absent on an in-progress body", ({
			expect,
		}) => {
			expect.assertions(1);

			const { createTime: _omitted, ...body } = validInProgressBody();
			const result = parseLuauExecutionTaskResponse({ body, headers: {}, status: 200 });

			assert(result.success);

			expect(result.data.createdAt).toBeUndefined();
		});

		it("should surface updatedAt as undefined when wire updateTime is absent on an in-progress body", ({
			expect,
		}) => {
			expect.assertions(1);

			const { updateTime: _omitted, ...body } = validInProgressBody();
			const result = parseLuauExecutionTaskResponse({ body, headers: {}, status: 200 });

			assert(result.success);

			expect(result.data.updatedAt).toBeUndefined();
		});

		it("should surface both timestamps as undefined on a COMPLETE body whose wire omits them", ({
			expect,
		}) => {
			expect.assertions(2);

			const {
				createTime: _ct,
				updateTime: _ut,
				...body
			} = validInProgressBody({
				output: { results: [] },
				state: "COMPLETE",
			});
			const result = parseLuauExecutionTaskResponse({ body, headers: {}, status: 200 });

			assert(result.success);

			expect(result.data.createdAt).toBeUndefined();
			expect(result.data.updatedAt).toBeUndefined();
		});

		it("should surface both timestamps as undefined on a FAILED body whose wire omits them", ({
			expect,
		}) => {
			expect.assertions(2);

			const {
				createTime: _ct,
				updateTime: _ut,
				...body
			} = validInProgressBody({
				error: { code: "SCRIPT_ERROR", message: "boom" },
				state: "FAILED",
			});
			const result = parseLuauExecutionTaskResponse({ body, headers: {}, status: 200 });

			assert(result.success);

			expect(result.data.createdAt).toBeUndefined();
			expect(result.data.updatedAt).toBeUndefined();
		});
	});

	describe("ref extraction across x-aep-resource path formats", () => {
		it.for([
			[
				"format 1: no version, no session",
				"universes/123/places/456/luau-execution-session-tasks/task-1",
				{
					placeId: "456",
					sessionId: undefined,
					taskId: "task-1",
					universeId: "123",
					versionId: undefined,
				},
			],
			[
				"format 2: with version, no session",
				"universes/123/places/456/versions/789/luau-execution-session-tasks/task-1",
				{
					placeId: "456",
					sessionId: undefined,
					taskId: "task-1",
					universeId: "123",
					versionId: "789",
				},
			],
			[
				"format 3: no version, with session",
				"universes/123/places/456/luau-execution-sessions/session-1/tasks/task-1",
				{
					placeId: "456",
					sessionId: "session-1",
					taskId: "task-1",
					universeId: "123",
					versionId: undefined,
				},
			],
			[
				"format 4: with version and session",
				"universes/123/places/456/versions/789/luau-execution-sessions/session-1/tasks/task-1",
				{
					placeId: "456",
					sessionId: "session-1",
					taskId: "task-1",
					universeId: "123",
					versionId: "789",
				},
			],
		] as const)("should extract ref from %s", ([, path, expected], { expect }) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({ path }),
				headers: {},
				status: 200,
			});

			assert(result.success);

			expect(result.data.ref).toStrictEqual(expected);
		});
	});

	it("should return an UnexpectedResponseError when the path does not match a supported x-aep-resource format", ({
		expect,
	}) => {
		expect.assertions(1);

		const result = parseLuauExecutionTaskResponse({
			body: validInProgressBody({ path: "not-a-valid-path" }),
			headers: {},
			status: 200,
		});

		assert(!result.success);

		expect(result.err).toBeInstanceOf(UnexpectedResponseError);
	});

	describe("malformed bodies", () => {
		it("should reject a non-record body", ({ expect }) => {
			expect.assertions(2);

			const result = parseLuauExecutionTaskResponse({
				body: "not an object",
				headers: {},
				status: 200,
			});

			assert(!result.success);

			expect(result.err).toBeInstanceOf(UnexpectedResponseError);
			expect(result.err.statusCode).toBe(200);
		});

		it("should carry the offending body on the malformed-response error", ({ expect }) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: { unexpected: true },
				headers: {},
				status: 200,
			});

			assert(!result.success);

			expect(result.err.details).toStrictEqual({ unexpected: true });
		});

		it.for(REQUIRED_STRING_FIELDS)(
			"should reject a body missing the required %s field",
			(field, { expect }) => {
				expect.assertions(1);

				const { [field]: _removed, ...rest } = validInProgressBody();
				const result = parseLuauExecutionTaskResponse({
					body: rest,
					headers: {},
					status: 200,
				});

				assert(!result.success);

				expect(result.err).toBeInstanceOf(UnexpectedResponseError);
			},
		);

		it.for(ALL_STRING_FIELDS)(
			"should reject a body whose %s field is not a string",
			(field, { expect }) => {
				expect.assertions(1);

				const result = parseLuauExecutionTaskResponse({
					body: validInProgressBody({ [field]: 123 }),
					headers: {},
					status: 200,
				});

				assert(!result.success);

				expect(result.err).toBeInstanceOf(UnexpectedResponseError);
			},
		);

		it.for(OPTIONAL_STRING_FIELDS)(
			"should reject a body whose %s is a string that does not parse to a Date",
			(field, { expect }) => {
				expect.assertions(1);

				const result = parseLuauExecutionTaskResponse({
					body: validInProgressBody({ [field]: "not-a-date" }),
					headers: {},
					status: 200,
				});

				assert(!result.success);

				expect(result.err).toBeInstanceOf(UnexpectedResponseError);
			},
		);

		it("should reject a body whose path is a non-string with a matching toString", ({
			expect,
		}) => {
			expect.assertions(1);

			const body = validInProgressBody({
				path: {
					toString: (): string => {
						return "universes/123/places/456/luau-execution-session-tasks/task-1";
					},
				},
			});
			const result = parseLuauExecutionTaskResponse({ body, headers: {}, status: 200 });

			assert(!result.success);

			expect(result.err).toBeInstanceOf(UnexpectedResponseError);
		});

		it("should propagate the response status code on the returned UnexpectedResponseError", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: "nope",
				headers: {},
				status: 502,
			});

			assert(!result.success);

			expect(result.err.statusCode).toBe(502);
		});
	});

	describe("binary input/output passthrough", () => {
		it("should surface binaryInput on the parsed task when present on the wire", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({
					binaryInput: "universes/123/luau-execution-session-task-binary-inputs/abc",
				}),
				headers: {},
				status: 200,
			});

			assert(result.success);

			expect(result.data.binaryInput).toBe(
				"universes/123/luau-execution-session-task-binary-inputs/abc",
			);
		});

		it("should surface enableBinaryOutput on the parsed task when present on the wire", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({ enableBinaryOutput: true }),
				headers: {},
				status: 200,
			});

			assert(result.success);

			expect(result.data.enableBinaryOutput).toBeTrue();
		});

		it("should surface binaryOutputUri on the parsed task when present on the wire", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody({
					binaryOutputUri: "https://storage.example.com/output?token=abc",
				}),
				headers: {},
				status: 200,
			});

			assert(result.success);

			expect(result.data.binaryOutputUri).toBe(
				"https://storage.example.com/output?token=abc",
			);
		});

		it("should surface all three as undefined when absent from the wire", ({ expect }) => {
			expect.assertions(3);

			const result = parseLuauExecutionTaskResponse({
				body: validInProgressBody(),
				headers: {},
				status: 200,
			});

			assert(result.success);

			expect(result.data.binaryInput).toBeUndefined();
			expect(result.data.enableBinaryOutput).toBeUndefined();
			expect(result.data.binaryOutputUri).toBeUndefined();
		});

		it.for([
			["binaryInput", 123],
			["binaryOutputUri", 123],
			["enableBinaryOutput", "not-a-boolean"],
		] as const)(
			"should reject a body whose %s field has the wrong type",
			([field, value], { expect }) => {
				expect.assertions(1);

				const result = parseLuauExecutionTaskResponse({
					body: validInProgressBody({ [field]: value }),
					headers: {},
					status: 200,
				});

				assert(!result.success);

				expect(result.err).toBeInstanceOf(UnexpectedResponseError);
			},
		);
	});
});
