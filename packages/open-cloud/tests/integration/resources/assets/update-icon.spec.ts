import { assert, describe, it } from "vitest";

import { PermissionError } from "#src/errors/permission-error";
import { AssetsClient } from "#src/resources/assets/index";
import { loadFixture } from "#tests/conformance/_helpers";
import { createFakeHttpClient } from "#tests/helpers/fake-http-client-validated";
import { createFakeSleep } from "#tests/helpers/fake-sleep";

function createClient(httpClient: ReturnType<typeof createFakeHttpClient>): AssetsClient {
	return new AssetsClient({
		credential: { apiKey: "key", kind: "apiKey" },
		httpClient,
		sleep: createFakeSleep(),
	});
}

function mockUpdate(
	httpClient: ReturnType<typeof createFakeHttpClient>,
): ReturnType<typeof createFakeHttpClient> {
	return httpClient
		.mockResponse({ body: loadFixture("assets", "update-icon-response.json"), status: 200 })
		.mockResponse({
			body: loadFixture("assets", "update-icon-operation-done-response.json"),
			status: 200,
		});
}

function sentBody(httpClient: ReturnType<typeof createFakeHttpClient>): FormData {
	const { body } = httpClient.requests[0]!.request;
	assert(body instanceof FormData);
	return body;
}

function sentRequestPart(httpClient: ReturnType<typeof createFakeHttpClient>): {
	readonly keys: Array<string>;
	readonly request: JSONValue;
} {
	const body = sentBody(httpClient);
	const part = body.get("request");
	assert(typeof part === "string");
	return { keys: [...body.keys()], request: JSON.parse(part) };
}

describe("assets updateIcon", () => {
	it("should patch only the icon and poll the operation until done", async ({ expect }) => {
		expect.assertions(2);

		const httpClient = mockUpdate(createFakeHttpClient());

		const result = await createClient(httpClient).updateIcon({
			assetId: "456",
			iconAssetId: "789",
		});

		expect(result).toStrictEqual({ data: undefined, success: true });
		expect(
			httpClient.requests.map(({ request }) => [request.method, request.url]),
		).toStrictEqual([
			["PATCH", "/assets/v1/assets/456?updateMask=icon"],
			["GET", "/assets/v1/operations/00000000-0000-0000-0000-000000000002"],
		]);
	});

	it("should send a JSON request part naming the icon asset and no file content", async ({
		expect,
	}) => {
		expect.assertions(1);

		const httpClient = mockUpdate(createFakeHttpClient());

		await createClient(httpClient).updateIcon({ assetId: "456", iconAssetId: "789" });

		expect(sentRequestPart(httpClient)).toStrictEqual({
			keys: ["request"],
			request: { assetId: "456", icon: "assets/789" },
		});
	});

	it("should encode the request part as a form field with no filename", async ({ expect }) => {
		// Node (undici) names a Blob part `filename="blob"`, which Roblox
		// rejects with 400.
		expect.assertions(2);

		const httpClient = mockUpdate(createFakeHttpClient());

		await createClient(httpClient).updateIcon({ assetId: "456", iconAssetId: "789" });

		const request = new Request("https://example.test", {
			body: sentBody(httpClient),
			method: "PATCH",
		});
		const encoded = await request.text();

		expect(encoded).toContain('Content-Disposition: form-data; name="request"\r\n');
		expect(encoded).not.toContain("filename=");
	});

	it("should send an empty icon to remove the icon", async ({ expect }) => {
		expect.assertions(1);

		const httpClient = mockUpdate(createFakeHttpClient());

		await createClient(httpClient).updateIcon({ assetId: "456", iconAssetId: undefined });

		expect(sentRequestPart(httpClient)).toMatchObject({
			request: { assetId: "456", icon: "" },
		});
	});

	it("should name the asset:write scope when the credential lacks it", async ({ expect }) => {
		expect.assertions(1);

		const httpClient = createFakeHttpClient().mockApiError({ statusCode: 403 });

		const result = await createClient(httpClient).updateIcon({
			assetId: "456",
			iconAssetId: "789",
		});
		assert(!result.success);
		assert(result.err instanceof PermissionError);

		expect(result.err.requiredScopes).toStrictEqual(["asset:write"]);
	});

	it("should return the poll failure", async ({ expect }) => {
		expect.assertions(1);

		const httpClient = createFakeHttpClient()
			.mockResponse({ body: loadFixture("assets", "update-icon-response.json"), status: 200 })
			.mockApiError({ statusCode: 403 });

		const result = await createClient(httpClient).updateIcon({
			assetId: "456",
			iconAssetId: "789",
		});

		expect(result.success).toBeFalse();
	});

	it("should send the access token of an OAuth credential on every request", async ({
		expect,
	}) => {
		expect.assertions(1);

		const httpClient = mockUpdate(createFakeHttpClient());
		const client = new AssetsClient({
			credential: { getAccessToken: () => "token", identity: "user-1", kind: "oauth" },
			httpClient,
			sleep: createFakeSleep(),
		});

		await client.updateIcon({ assetId: "456", iconAssetId: "789" });

		expect(httpClient.requests.map(({ config }) => config.credential)).toStrictEqual([
			{ accessToken: "token", kind: "oauth" },
			{ accessToken: "token", kind: "oauth" },
		]);
	});
});
