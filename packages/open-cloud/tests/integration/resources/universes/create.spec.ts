import { assert, describe, it } from "vitest";

import { ApiError } from "#src/errors/api-error";
import { PermissionError } from "#src/errors/permission-error";
import { ValidationError } from "#src/errors/validation";
import { UniversesClient } from "#src/resources/universes/client";
import { createFakeHttpClient } from "#tests/helpers/fake-http-client-validated";
import { createFakeSleep } from "#tests/helpers/fake-sleep";

const ALL_RESOURCES_MESSAGE = "Scope must be configured to allow all resources.";

function makeClient(httpClient: ReturnType<typeof createFakeHttpClient>): UniversesClient {
	return new UniversesClient({
		credential: { apiKey: "test-key", kind: "apiKey" },
		httpClient,
		sleep: createFakeSleep(),
	});
}

describe("universesClient.create", () => {
	it("should post the template and return the new universe and root place IDs", async ({
		expect,
	}) => {
		expect.assertions(2);

		const httpClient = createFakeHttpClient().mockResponse({
			body: { rootPlaceId: 90219523807005, universeId: 10785157049 },
			status: 200,
		});

		const result = await makeClient(httpClient).create({ templatePlaceId: "95206881" });

		expect(result).toStrictEqual({
			data: { rootPlaceId: "90219523807005", universeId: "10785157049" },
			success: true,
		});
		expect(httpClient.requests.map(({ request }) => request)).toStrictEqual([
			{
				body: { templatePlaceId: 95206881 },
				headers: { "content-type": "application/json" },
				method: "POST",
				url: "/universes/v1/universes/create",
			},
		]);
	});

	it("should send the owning group as the groupId query parameter", async ({ expect }) => {
		expect.assertions(1);

		const httpClient = createFakeHttpClient().mockResponse({
			body: { rootPlaceId: 2, universeId: 1 },
			status: 200,
		});

		await makeClient(httpClient).create({ groupId: "456", templatePlaceId: "95206881" });

		expect(httpClient.requests[0]!.request.url).toBe(
			"/universes/v1/universes/create?groupId=456",
		);
	});

	it("should reject a malformed template place ID before sending", async ({ expect }) => {
		expect.assertions(2);

		const httpClient = createFakeHttpClient();

		const result = await makeClient(httpClient).create({ templatePlaceId: "0" });

		assert(!result.success);

		expect(result.err).toBeInstanceOf(ValidationError);
		expect(httpClient.requests).toHaveLength(0);
	});

	it("should surface a 400 for an invalid template as an ApiError", async ({ expect }) => {
		expect.assertions(2);

		const httpClient = createFakeHttpClient().mockApiError({
			message: "Invalid Template Place Id",
			statusCode: 400,
		});

		const result = await makeClient(httpClient).create({});

		assert(!result.success);
		assert(result.err instanceof ApiError);

		expect(result.err.statusCode).toBe(400);
		expect(result.err.message).toContain("Invalid Template Place Id");
	});

	it.for([
		["without a message", { statusCode: 403 }],
		[
			"that says the scope must cover all resources",
			{ message: ALL_RESOURCES_MESSAGE, statusCode: 403 },
		],
	] as const)(
		"should surface a 403 %s as a PermissionError naming universe:write",
		async ([, apiError], { expect }) => {
			expect.assertions(2);

			const httpClient = createFakeHttpClient().mockApiError(apiError);

			const result = await makeClient(httpClient).create({ templatePlaceId: "95206881" });

			assert(!result.success);
			assert(result.err instanceof PermissionError);

			expect(result.err.requiredScopes).toStrictEqual(["universe:write"]);
			expect(result.err.operationKey).toBe("universes.create");
		},
	);

	it("should not retry a bare 500, so a create that may have landed is not sent twice", async ({
		expect,
	}) => {
		expect.assertions(2);

		const httpClient = createFakeHttpClient()
			.mockApiError({ statusCode: 500 })
			.mockResponse({ body: { rootPlaceId: 2, universeId: 1 }, status: 200 });

		const result = await makeClient(httpClient).create({ templatePlaceId: "95206881" });

		assert(!result.success);
		assert(result.err instanceof ApiError);

		expect(result.err.statusCode).toBe(500);
		expect(httpClient.requests).toHaveLength(1);
	});

	it("should retry a rate-limited create, which Roblox did not process", async ({ expect }) => {
		expect.assertions(2);

		const httpClient = createFakeHttpClient()
			.mockRateLimit({ retryAfterSeconds: 1 })
			.mockResponse({ body: { rootPlaceId: 2, universeId: 1 }, status: 200 });

		const result = await makeClient(httpClient).create({ templatePlaceId: "95206881" });

		expect(result).toStrictEqual({
			data: { rootPlaceId: "2", universeId: "1" },
			success: true,
		});
		expect(httpClient.requests).toHaveLength(2);
	});
});
