import { assert, describe, it } from "vitest";

import type { HttpRequest, RequestConfig } from "#src/internal/http/types";
import { loadFixture } from "#tests/conformance/_helpers";
import { createFakeHttpClient, FakeHttpClientContractError } from "./fake-http-client-validated.ts";
import { validGamePassBody } from "./game-passes.ts";

const config: RequestConfig = {
	baseUrl: "https://apis.roblox.test",
	credential: { apiKey: "test", kind: "apiKey" },
};

const gamePassGet: HttpRequest = {
	method: "GET",
	url: "/game-passes/v1/universes/42/game-passes/999/creator",
};

function iconPatch(part: Blob | string): HttpRequest {
	const body = new FormData();
	if (typeof part === "string") {
		body.append("request", part);
	} else {
		body.append("request", part, "request.json");
	}

	return { body, method: "PATCH", url: "/assets/v1/assets/456?updateMask=icon" };
}

describe(createFakeHttpClient, () => {
	describe("schema validation", () => {
		describe("off", () => {
			it("should accept any body unchanged", async ({ expect }) => {
				expect.assertions(2);

				const fake = createFakeHttpClient({ schemaValidation: "off" }).mockResponse({
					body: { completely: "invalid" },
					status: 200,
				});

				const result = await fake.request(gamePassGet, config);

				assert(result.success);

				expect(result.data.body).toStrictEqual({ completely: "invalid" });
				expect(fake.schemaViolations).toStrictEqual([]);
			});
		});

		describe("strict (default)", () => {
			it("should reject an invalid body when no mode is passed", async ({ expect }) => {
				expect.assertions(1);

				const fake = createFakeHttpClient().mockResponse({
					body: { completely: "invalid" },
					status: 200,
				});

				await expect(fake.request(gamePassGet, config)).rejects.toBeInstanceOf(
					FakeHttpClientContractError,
				);
			});

			it("should throw on a response body that violates the operation schema", async ({
				expect,
			}) => {
				expect.assertions(1);

				const fake = createFakeHttpClient({ schemaValidation: "strict" }).mockResponse({
					body: { completely: "invalid" },
					status: 200,
				});

				await expect(fake.request(gamePassGet, config)).rejects.toBeInstanceOf(
					FakeHttpClientContractError,
				);
			});

			it("should throw on a request body that violates the operation schema", async ({
				expect,
			}) => {
				expect.assertions(1);

				const patchUniverse: HttpRequest = {
					body: { displayName: 42 },
					method: "PATCH",
					url: "/cloud/v2/universes/42",
				};
				const fake = createFakeHttpClient({ schemaValidation: "strict" }).mockResponse({
					body: {},
					status: 200,
				});

				await expect(fake.request(patchUniverse, config)).rejects.toMatchObject({
					violation: { direction: "request" },
				});
			});

			it("should throw on an unknown url with a helpful message", async ({ expect }) => {
				expect.assertions(1);

				const fake = createFakeHttpClient({ schemaValidation: "strict" }).mockResponse({
					body: {},
					status: 200,
				});

				await expect(
					fake.request({ method: "GET", url: "/does-not-exist/1" }, config),
				).rejects.toThrowWithMessage(
					FakeHttpClientContractError,
					/no operation matches GET \/does-not-exist\/1/,
				);
			});

			it("should pass through a schema-valid response body", async ({ expect }) => {
				expect.assertions(2);

				const fake = createFakeHttpClient({ schemaValidation: "strict" }).mockResponse({
					body: validGamePassBody(),
					status: 200,
				});

				const result = await fake.request(gamePassGet, config);

				assert(result.success);

				expect(result.data.status).toBe(200);
				expect(fake.schemaViolations).toStrictEqual([]);
			});

			it("should attach the offending violation to the thrown error", async ({ expect }) => {
				expect.assertions(1);

				const fake = createFakeHttpClient({ schemaValidation: "strict" }).mockResponse({
					body: { completely: "invalid" },
					status: 200,
				});

				await expect(fake.request(gamePassGet, config)).rejects.toMatchObject({
					violation: {
						direction: "response",
						pathTemplate:
							"/game-passes/v1/universes/{universeId}/game-passes/{gamePassId}/creator",
					},
				});
			});
		});

		describe("multipart", () => {
			it("should throw on a field part encoded as a file and keep the mock queued", async ({
				expect,
			}) => {
				expect.assertions(2);

				const fake = createFakeHttpClient().mockResponse({
					body: loadFixture("assets", "update-icon-response.json"),
					status: 200,
				});

				await expect(
					fake.request(iconPatch(new Blob(["{}"])), config),
				).rejects.toMatchObject({
					violation: {
						direction: "request",
						pathTemplate: "/assets/v1/assets/{assetId}",
					},
				});
				expect(fake.pendingMocks).toBe(1);
			});

			it("should consume mocks in call order behind a multipart request", async ({
				expect,
			}) => {
				expect.assertions(2);

				const fake = createFakeHttpClient()
					.mockResponse({
						body: loadFixture("assets", "update-icon-response.json"),
						status: 200,
					})
					.mockResponse({ body: validGamePassBody(), status: 200 })
					.mockResponse({ body: validGamePassBody(), status: 200 });

				const results = await Promise.all([
					fake.request(iconPatch("{}"), config),
					fake.request(gamePassGet, config),
				]);
				await fake.request(gamePassGet, config);

				expect(results.map((result) => result.success)).toStrictEqual([true, true]);
				expect(fake.requests.map(({ request }) => request.method)).toStrictEqual([
					"PATCH",
					"GET",
					"GET",
				]);
			});

			it("should record a multipart violation under warn", async ({ expect }) => {
				expect.assertions(1);

				const fake = createFakeHttpClient({ schemaValidation: "warn" }).mockResponse({
					body: loadFixture("assets", "update-icon-response.json"),
					status: 200,
				});

				await fake.request(iconPatch(new Blob(["{}"])), config);

				expect(fake.schemaViolations).toStrictEqual([
					expect.objectContaining({
						errors: [
							'part "request" is a field but is encoded as a file with filename "request.json"',
						],
					}),
				]);
			});
		});

		describe("warn", () => {
			it("should record violations without throwing", async ({ expect }) => {
				expect.assertions(2);

				const fake = createFakeHttpClient({ schemaValidation: "warn" }).mockResponse({
					body: { completely: "invalid" },
					status: 200,
				});

				const result = await fake.request(gamePassGet, config);

				assert(result.success);

				expect(fake.schemaViolations).toHaveLength(1);
				expect(fake.schemaViolations[0]!.direction).toBe("response");
			});

			it("should stay silent on a schema-valid response", async ({ expect }) => {
				expect.assertions(1);

				const fake = createFakeHttpClient({ schemaValidation: "warn" }).mockResponse({
					body: validGamePassBody(),
					status: 200,
				});

				await fake.request(gamePassGet, config);

				expect(fake.schemaViolations).toStrictEqual([]);
			});
		});
	});
});
