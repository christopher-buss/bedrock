import { assert, describe, it } from "vitest";

import { ApiError } from "#src/errors/api-error";
import { PermissionError } from "#src/errors/permission-error";
import { ValidationError } from "#src/errors/validation";
import { PlacesClient } from "#src/resources/places/client";
import { createFakeHttpClient } from "#tests/helpers/fake-http-client-validated";
import { createFakeSleep } from "#tests/helpers/fake-sleep";

const ALL_RESOURCES_MESSAGE = "Scope must be configured to allow all resources.";

function makeClient(httpClient: ReturnType<typeof createFakeHttpClient>): PlacesClient {
	return new PlacesClient({
		credential: { apiKey: "test-key", kind: "apiKey" },
		httpClient,
		sleep: createFakeSleep(),
	});
}

describe("placesClient.create", () => {
	it("should post the template to the universe's places and return the new place ID", async ({
		expect,
	}) => {
		expect.assertions(2);

		const httpClient = createFakeHttpClient().mockResponse({
			body: { placeId: 84877747716870 },
			status: 200,
		});

		const result = await makeClient(httpClient).create({
			templatePlaceId: "95206881",
			universeId: "123",
		});

		expect(result).toStrictEqual({ data: { placeId: "84877747716870" }, success: true });
		expect(httpClient.requests.map(({ request }) => request)).toStrictEqual([
			{
				body: { templatePlaceId: 95206881 },
				headers: { "content-type": "application/json" },
				method: "POST",
				url: "/universes/v1/user/universes/123/places",
			},
		]);
	});

	it("should reject a malformed template place ID before sending", async ({ expect }) => {
		expect.assertions(2);

		const httpClient = createFakeHttpClient();

		const result = await makeClient(httpClient).create({
			templatePlaceId: "0",
			universeId: "123",
		});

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

		const result = await makeClient(httpClient).create({ universeId: "123" });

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
		"should surface a 403 %s as a PermissionError naming universe.place:write",
		async ([, apiError], { expect }) => {
			expect.assertions(2);

			const httpClient = createFakeHttpClient().mockApiError(apiError);

			const result = await makeClient(httpClient).create({
				templatePlaceId: "95206881",
				universeId: "123",
			});

			assert(!result.success);
			assert(result.err instanceof PermissionError);

			expect(result.err.requiredScopes).toStrictEqual(["universe.place:write"]);
			expect(result.err.operationKey).toBe("places.create");
		},
	);

	it("should keep the all-resources scope message on the PermissionError", async ({ expect }) => {
		expect.assertions(1);

		const httpClient = createFakeHttpClient().mockApiError({
			message: ALL_RESOURCES_MESSAGE,
			statusCode: 403,
		});

		const result = await makeClient(httpClient).create({
			templatePlaceId: "95206881",
			universeId: "123",
		});

		assert(!result.success);

		expect(result.err.message).toContain(ALL_RESOURCES_MESSAGE);
	});

	it("should not retry a bare 500, so a create that may have landed is not sent twice", async ({
		expect,
	}) => {
		expect.assertions(2);

		const httpClient = createFakeHttpClient()
			.mockApiError({ statusCode: 500 })
			.mockResponse({ body: { placeId: 1 }, status: 200 });

		const result = await makeClient(httpClient).create({
			templatePlaceId: "95206881",
			universeId: "123",
		});

		assert(!result.success);
		assert(result.err instanceof ApiError);

		expect(result.err.statusCode).toBe(500);
		expect(httpClient.requests).toHaveLength(1);
	});

	it("should not retry a network failure on a create", async ({ expect }) => {
		expect.assertions(2);

		const httpClient = createFakeHttpClient()
			.mockNetworkError({ message: "socket hang up" })
			.mockResponse({ body: { placeId: 1 }, status: 200 });

		const result = await makeClient(httpClient).create({
			templatePlaceId: "95206881",
			universeId: "123",
		});

		expect(result.success).toBeFalse();
		expect(httpClient.requests).toHaveLength(1);
	});

	it("should retry a rate-limited create, which Roblox did not process", async ({ expect }) => {
		expect.assertions(2);

		const httpClient = createFakeHttpClient()
			.mockRateLimit({ retryAfterSeconds: 1 })
			.mockResponse({ body: { placeId: 7 }, status: 200 });

		const result = await makeClient(httpClient).create({
			templatePlaceId: "95206881",
			universeId: "123",
		});

		expect(result).toStrictEqual({ data: { placeId: "7" }, success: true });
		expect(httpClient.requests).toHaveLength(2);
	});
});
