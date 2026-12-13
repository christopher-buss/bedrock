import {
	asRobloxAssetId,
	createPlaceDriver,
	createUniverseDriver,
	deploy,
} from "@bedrock-rbx/core";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import { createFakeHttpClient, validUniverseBody } from "@bedrock-rbx/ocale/testing";
import { UniversesClient } from "@bedrock-rbx/ocale/universes";

import { assert, describe, it } from "vitest";

import type { Config } from "#src/core/schema";
import type { DriverRegistry } from "#src/ports/resource-driver";
import { environmentFrom } from "#tests/helpers/environment";
import { fakeStateStore } from "#tests/helpers/state-store";

const UNIVERSE_ID = "1234567890";

const unused = {
	create() {
		throw new Error("Unexpected create");
	},
	retire() {
		throw new Error("Unexpected retire");
	},
};

type FakeHttpClient = ReturnType<typeof createFakeHttpClient>;

function universeBody(owner: { group: string } | { user: string }): unknown {
	return validUniverseBody({
		path: `universes/${UNIVERSE_ID}`,
		rootPlace: `universes/${UNIVERSE_ID}/places/4711`,
		...("group" in owner ? { group: owner.group, user: undefined } : { user: owner.user }),
	});
}

function ownerFixture(config: Config, httpClient: FakeHttpClient) {
	const store = fakeStateStore({
		initial: { production: { environment: "production", resources: [], version: 1 } },
	});
	const clientOptions = {
		credential: { apiKey: "fake", kind: "apiKey" } as const,
		httpClient,
		sleep: async () => {},
	};
	const places = new PlacesClient(clientOptions);
	async function readFile(): Promise<Uint8Array> {
		throw new Error("readFile must not run for a config-only universe");
	}

	const registry = {
		badge: unused,
		developerProduct: unused,
		gamePass: unused,
		place: createPlaceDriver({
			client: places,
			readFile,
			universeId: asRobloxAssetId(UNIVERSE_ID),
		}),
		universe: createUniverseDriver({ places, universes: new UniversesClient(clientOptions) }),
	} satisfies DriverRegistry;
	return {
		options: {
			config,
			environment: "production",
			getEnv: environmentFrom({}),
			live: false,
			readFile,
			registry,
			statePort: store.port,
		},
		store,
	};
}

function writes(httpClient: FakeHttpClient): ReadonlyArray<string> {
	return httpClient.requests
		.filter(({ request }) => request.method !== "GET")
		.map(({ request }) => `${request.method} ${request.url}`);
}

function withGroup(groupId: string): Config {
	return {
		environments: { production: {} },
		universe: { groupId, universeId: UNIVERSE_ID, voiceChatEnabled: true },
	};
}

describe("universe ownership check", () => {
	it("should deploy unchanged when the declared groupId owns the universe", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const http = createFakeHttpClient()
			.mockResponse({ body: universeBody({ group: "groups/42" }), status: 200 })
			.mockResponse({ body: universeBody({ group: "groups/42" }), status: 200 });
		const fixture = ownerFixture(withGroup("42"), http);

		const result = await deploy(fixture.options);
		assert(result.success, JSON.stringify(result));

		expect(writes(http)).toHaveLength(1);
		expect(result.data.resources.map(({ kind }) => kind)).toStrictEqual(["universe"]);
	});

	it("should fail before any write when another group owns the universe", async ({ expect }) => {
		expect.hasAssertions();

		const http = createFakeHttpClient().mockResponse({
			body: universeBody({ group: "groups/7" }),
			status: 200,
		});
		const fixture = ownerFixture(withGroup("42"), http);

		const result = await deploy(fixture.options);

		expect(result).toStrictEqual({
			err: {
				declaredGroupId: "42",
				kind: "universeOwnerMismatch",
				liveOwner: { id: "7", kind: "group" },
				universeId: UNIVERSE_ID,
			},
			success: false,
		});
		expect(writes(http)).toBeEmpty();
	});

	it("should fail before any write when a user with the same ID owns the universe", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const http = createFakeHttpClient().mockResponse({
			body: universeBody({ user: "users/42" }),
			status: 200,
		});
		const fixture = ownerFixture(withGroup("42"), http);

		const result = await deploy(fixture.options);

		expect(result).toMatchObject({
			err: { kind: "universeOwnerMismatch", liveOwner: { id: "42", kind: "user" } },
			success: false,
		});
		expect(writes(http)).toBeEmpty();
	});

	it("should fail before any write when the owner cannot be read", async ({ expect }) => {
		expect.hasAssertions();

		const http = createFakeHttpClient().mockApiError({ message: "refused", statusCode: 403 });
		const fixture = ownerFixture(withGroup("42"), http);

		const result = await deploy(fixture.options);

		expect(result).toMatchObject({
			err: { kind: "liveCheckFailed", resourceKind: "universe" },
			success: false,
		});
		expect(http.requests).toHaveLength(1);
	});

	it("should read no owner when the universe declares no groupId", async ({ expect }) => {
		expect.hasAssertions();

		const http = createFakeHttpClient().mockResponse({
			body: universeBody({ user: "users/7777" }),
			status: 200,
		});
		const fixture = ownerFixture(
			{
				environments: { production: {} },
				universe: { universeId: UNIVERSE_ID, voiceChatEnabled: true },
			},
			http,
		);

		const result = await deploy(fixture.options);
		assert(result.success, JSON.stringify(result));

		expect(http.requests.map(({ request }) => request.method)).toStrictEqual(["PATCH"]);
	});

	it("should never write groupId to Roblox or State", async ({ expect }) => {
		expect.hasAssertions();

		const http = createFakeHttpClient()
			.mockResponse({ body: universeBody({ group: "groups/42" }), status: 200 })
			.mockResponse({ body: universeBody({ group: "groups/42" }), status: 200 });
		const fixture = ownerFixture(withGroup("42"), http);

		const result = await deploy(fixture.options);
		assert(result.success, JSON.stringify(result));

		expect(JSON.stringify(http.requests.map(({ request }) => request))).not.toContain(
			"groupId",
		);
		expect(JSON.stringify(result.data)).not.toContain("groupId");
	});

	it("should skip the check when the universe Driver cannot read its owner", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const http = createFakeHttpClient().mockResponse({
			body: universeBody({ user: "users/7777" }),
			status: 200,
		});
		const fixture = ownerFixture(withGroup("42"), http);
		const { readOwner, ...ownerless } = fixture.options.registry.universe;
		assert(readOwner !== undefined);

		const result = await deploy({
			...fixture.options,
			registry: { ...fixture.options.registry, universe: ownerless },
		});

		expect(result.success).toBeTrue();
	});
});
