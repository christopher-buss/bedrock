import { assert, describe, it } from "vitest";

import { parseLuauExecutionTaskResponse } from "#src/domains/cloud-v2/luau-execution-tasks/parsers";
import { loadFixture } from "./_helpers.ts";

// cspell:ignore HXYZ

// Submit/get captures recorded 2026-05-12 (whole-second timeout) and
// 2026-11-30 (fractional timeout) at apis.roblox.com.
// Universe/place/version ids are 123/456/789, with placeholder session/task
// ids; their original field presence, timestamps and output are preserved.
//
// The vendored `LuauExecutionSessionTask` schema declares `timeout` as
// `format: "duration"` (ISO 8601 e.g. `"PT3S"`), but the upstream
// example and the live server both emit `"<n>s"` (e.g. `"3s"`). Ajv
// rejects the live shape against the declared format, so unlike the
// other resource specs this file does not run the schema validator
// against the recorded fixtures; the parser round-trip below covers
// the divergence between hand-built test bodies and the live wire.

describe("luau-execution-tasks fixtures", () => {
	describe(parseLuauExecutionTaskResponse, () => {
		it("should round-trip submit-response-processing.json into an in-progress task whose timestamps are undefined", ({
			expect,
		}) => {
			expect.assertions(5);

			const body = loadFixture("luau-execution-tasks", "submit-response-processing.json");

			const result = parseLuauExecutionTaskResponse({ body, headers: {}, status: 200 });

			assert(result.success);

			expect(result.data.state).toBe("PROCESSING");
			expect(result.data.user).toBe("1910140");
			expect(result.data.timeoutSeconds).toBe(60);
			expect(result.data.createdAt).toBeUndefined();
			expect(result.data.updatedAt).toBeUndefined();
		});

		it("should round-trip get-response-complete.json into a COMPLETE task whose timestamps and output are surfaced", ({
			expect,
		}) => {
			expect.assertions(5);

			const body = loadFixture("luau-execution-tasks", "get-response-complete.json");

			const result = parseLuauExecutionTaskResponse({ body, headers: {}, status: 200 });

			assert(result.success);
			assert(result.data.state === "COMPLETE");

			expect(result.data.output.results).toStrictEqual([1]);
			expect(result.data.createdAt).toStrictEqual(new Date("2026-05-12T01:42:25.171Z"));
			expect(result.data.updatedAt).toStrictEqual(new Date("2026-05-12T01:42:26.443Z"));
			expect(result.data.timeoutSeconds).toBe(60);
			expect(result.data.ref).toStrictEqual({
				placeId: "456",
				sessionId: "01HXYZ-session",
				taskId: "01HXYZ-task",
				universeId: "123",
				versionId: "789",
			});
		});

		it.for([
			"submit-response-fractional-timeout.json",
			"get-response-complete-fractional-timeout.json",
		])(
			"should surface the fractional timeout in %s as timeoutSeconds 5.5",
			(fixture, { expect }) => {
				expect.assertions(1);

				const body = loadFixture("luau-execution-tasks", fixture);

				const result = parseLuauExecutionTaskResponse({ body, headers: {}, status: 200 });

				assert(result.success);

				expect(result.data.timeoutSeconds).toBe(5.5);
			},
		);
	});
});
