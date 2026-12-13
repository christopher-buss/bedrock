import {
	asResourceKey,
	asRobloxAssetId,
	createPlaceDriver,
	createUniverseDriver,
	deploy,
	type DriverRegistry,
} from "@bedrock-rbx/core";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import {
	createFakeHttpClient,
	type FakeHttpClient,
	validPlaceBody,
	validUniverseBody,
} from "@bedrock-rbx/ocale/testing";
import { UniversesClient } from "@bedrock-rbx/ocale/universes";

import { assert, describe, it } from "vitest";

import type { Config } from "#src/core/schema";
import { requestLines } from "#tests/helpers/asset-icon";
import { gamePassCurrent } from "#tests/helpers/resources";
import { type FakeStateStore, fakeStateStore } from "#tests/helpers/state-store";

const NEW_UNIVERSE_ID = "900";
const ROOT_PLACE_ID = "901";
const CREATE_URL = "POST /universes/v1/universes/create";
const PLACE_PATCH_URL = `PATCH /cloud/v2/universes/${NEW_UNIVERSE_ID}/places/${ROOT_PLACE_ID}?updateMask=displayName`;

const trap = {
	create() {
		throw new Error("Unexpected create");
	},
	retire() {
		throw new Error("Unexpected retire");
	},
};

interface Clients {
	readonly places: FakeHttpClient;
	readonly universes: FakeHttpClient;
}

function registryFor({ places, universes }: Clients): DriverRegistry {
	const options = {
		credential: { apiKey: "fake", kind: "apiKey" as const },
		sleep: async () => {},
	};
	const placesClient = new PlacesClient({ ...options, httpClient: places });
	return {
		badge: trap,
		developerProduct: trap,
		gamePass: trap,
		place: createPlaceDriver({
			client: placesClient,
			readFile: async () => new Uint8Array(),
			universeId: asRobloxAssetId(NEW_UNIVERSE_ID),
		}),
		universe: createUniverseDriver({
			places: placesClient,
			universes: new UniversesClient({ ...options, httpClient: universes }),
		}),
	};
}

function provisionConfig(universe: Record<string, unknown> = {}): Config {
	return {
		environments: { production: {} },
		places: { start: { displayName: "Start" } },
		universe: { startPlace: "start", ...universe },
	};
}

function created(): { body: unknown; status: number } {
	return {
		body: { rootPlaceId: Number(ROOT_PLACE_ID), universeId: Number(NEW_UNIVERSE_ID) },
		status: 200,
	};
}

function universeBody(): unknown {
	return validUniverseBody({
		path: `universes/${NEW_UNIVERSE_ID}`,
		rootPlace: `universes/${NEW_UNIVERSE_ID}/places/${ROOT_PLACE_ID}`,
	});
}

async function deployWith(config: Config, clients: Clients & { readonly store: FakeStateStore }) {
	return deploy({
		config,
		environment: "production",
		live: false,
		readFile: async () => new Uint8Array(),
		registry: registryFor(clients),
		statePort: clients.store.port,
	});
}

describe("never creating a second universe", () => {
	it("should keep both IDs in State when a later step fails, and create no universe on the next Deploy", async ({
		expect,
	}) => {
		expect.assertions(3);

		const universes = createFakeHttpClient()
			.mockApiError({ statusCode: 400 })
			.mockResponse(created());
		const places = createFakeHttpClient().mockApiError({ statusCode: 400 });
		const store = fakeStateStore();

		const first = await deployWith(provisionConfig(), { places, store, universes });
		assert(!first.success);

		expect(store.states.get("production")!.resources).toMatchObject([
			{
				kind: "universe",
				outputs: { rootPlaceId: ROOT_PLACE_ID, universeId: NEW_UNIVERSE_ID },
			},
			{ key: "start", outputs: { placeId: ROOT_PLACE_ID } },
		]);

		places.mockResponse({ body: validPlaceBody(), status: 200 });
		const second = await deployWith(provisionConfig(), { places, store, universes });
		assert(second.success, JSON.stringify(second));

		expect(requestLines(universes)).toStrictEqual([CREATE_URL, CREATE_URL]);
		expect(requestLines(places)).toStrictEqual([PLACE_PATCH_URL, PLACE_PATCH_URL]);
	});

	it("should stop with Import guidance and hold the universe when the create ends without a known result", async ({
		expect,
	}) => {
		expect.assertions(3);

		const universes = createFakeHttpClient()
			.mockApiError({ statusCode: 400 })
			.mockApiError({ statusCode: 500 });
		const places = createFakeHttpClient();
		const store = fakeStateStore();

		const result = await deployWith(provisionConfig(), { places, store, universes });
		assert(!result.success);

		expect(result.err).toStrictEqual({
			creates: [expect.objectContaining({ key: "main", kind: "universe" })],
			kind: "unconfirmedPaidCreates",
		});
		expect(requestLines(universes)).toStrictEqual([CREATE_URL, CREATE_URL]);
		expect(store.states.get("production")!.unconfirmedPaidCreates).toStrictEqual([
			expect.objectContaining({ key: "main", kind: "universe" }),
		]);
	});

	it.for([
		[
			"a success reply with a malformed body",
			(http: FakeHttpClient) => http.mockResponse({ body: {}, status: 200 }),
		],
		[
			"a connection reset after the send",
			(http: FakeHttpClient) => {
				return http.mockNetworkError({
					cause: Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }),
				});
			},
		],
	] as const)(
		"should hold the universe after %s and send no second create on the next Deploy",
		async ([, mockOutcome], { expect }) => {
			expect.assertions(3);

			const universes = mockOutcome(createFakeHttpClient().mockApiError({ statusCode: 400 }));
			const places = createFakeHttpClient();
			const store = fakeStateStore();
			const first = await deployWith(provisionConfig(), { places, store, universes });
			assert(!first.success);

			expect(store.states.get("production")!.unconfirmedPaidCreates).toStrictEqual([
				expect.objectContaining({ key: "main", kind: "universe" }),
			]);

			const second = await deployWith(provisionConfig(), { places, store, universes });
			assert(!second.success);

			expect(second.err.kind).toBe("unconfirmedPaidCreates");
			expect(requestLines(universes)).toStrictEqual([CREATE_URL, CREATE_URL]);
		},
	);

	it("should keep stopping without a request until the config names the universe's ID, then drop the hold", async ({
		expect,
	}) => {
		expect.assertions(5);

		const universes = createFakeHttpClient()
			.mockApiError({ statusCode: 400 })
			.mockApiError({ statusCode: 500 });
		const places = createFakeHttpClient();
		const store = fakeStateStore();
		const first = await deployWith(provisionConfig(), { places, store, universes });
		assert(!first.success);

		const second = await deployWith(provisionConfig(), { places, store, universes });
		assert(!second.success && second.err.kind === "unconfirmedPaidCreates");

		expect(requestLines(universes)).toHaveLength(2);

		universes
			.mockResponse({ body: universeBody(), status: 200 })
			.mockResponse({ body: universeBody(), status: 200 });
		places.mockResponse({ body: validPlaceBody(), status: 200 });
		const imported = await deployWith(
			provisionConfig({ universeId: NEW_UNIVERSE_ID, voiceChatEnabled: true }),
			{ places, store, universes },
		);
		assert(imported.success, JSON.stringify(imported));

		expect(requestLines(universes).slice(2)).not.toContain(CREATE_URL);
		expect(requestLines(places)).toStrictEqual([PLACE_PATCH_URL]);
		expect(store.states.get("production")!.resources).toContainEqual(
			expect.objectContaining({ key: "start", outputs: { placeId: ROOT_PLACE_ID } }),
		);
		expect(store.states.get("production")!.unconfirmedPaidCreates).toBeUndefined();
	});

	it("should keep the same universe, its ID moved into Outputs, when universeId is removed from a deployed entry", async ({
		expect,
	}) => {
		expect.assertions(3);

		const universes = createFakeHttpClient()
			.mockResponse({ body: universeBody(), status: 200 })
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient()
			.mockResponse({ body: validPlaceBody(), status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const store = fakeStateStore();
		const adopted: Config = {
			environments: { production: { places: { start: { placeId: ROOT_PLACE_ID } } } },
			places: { start: { displayName: "Start" } },
			universe: { universeId: NEW_UNIVERSE_ID, voiceChatEnabled: true },
		};
		const first = await deployWith(adopted, { places, store, universes });
		assert(first.success, JSON.stringify(first));

		const second = await deployWith(
			{ ...adopted, universe: { startPlace: "start", voiceChatEnabled: false } },
			{ places, store, universes },
		);
		assert(second.success, JSON.stringify(second));

		expect(requestLines(universes)).not.toContain(CREATE_URL);
		expect(requestLines(universes).at(-1)).toBe(
			`PATCH /cloud/v2/universes/${NEW_UNIVERSE_ID}?updateMask=voiceChatEnabled`,
		);
		expect(store.states.get("production")!.resources[0]!.outputs).toStrictEqual({
			rootPlaceId: ROOT_PLACE_ID,
			universeId: NEW_UNIVERSE_ID,
		});
	});

	it("should refuse a different universeId on a provisioned entry, naming Import", async ({
		expect,
	}) => {
		expect.assertions(2);

		const universes = createFakeHttpClient()
			.mockApiError({ statusCode: 400 })
			.mockResponse(created());
		const places = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });
		const store = fakeStateStore();
		const first = await deployWith(provisionConfig(), { places, store, universes });
		assert(first.success, JSON.stringify(first));

		const second = await deployWith(provisionConfig({ universeId: "555" }), {
			places,
			store,
			universes,
		});
		assert(!second.success);

		assert(second.err.kind === "buildDesiredFailed");
		assert(second.err.cause.kind === "renameRejected");

		expect(second.err.cause.message).toContain("import universe 555");
		expect(requestLines(universes)).toStrictEqual([CREATE_URL, CREATE_URL]);
	});

	it("should deploy as before when a provisioned entry names its own universe's ID", async ({
		expect,
	}) => {
		expect.assertions(1);

		const universes = createFakeHttpClient()
			.mockApiError({ statusCode: 400 })
			.mockResponse(created())
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient()
			.mockResponse({ body: validPlaceBody(), status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const store = fakeStateStore();
		const first = await deployWith(provisionConfig(), { places, store, universes });
		assert(first.success, JSON.stringify(first));

		const second = await deployWith(
			provisionConfig({ universeId: NEW_UNIVERSE_ID, voiceChatEnabled: true }),
			{ places, store, universes },
		);
		assert(second.success, JSON.stringify(second));

		expect(requestLines(universes).slice(2)).toStrictEqual([
			`PATCH /cloud/v2/universes/${NEW_UNIVERSE_ID}?updateMask=voiceChatEnabled`,
		]);
	});

	it("should keep the universe hold through a Deploy whose config names no universe", async ({
		expect,
	}) => {
		expect.assertions(2);

		const universeHold = {
			key: asResourceKey("main"),
			name: "main",
			kind: "universe" as const,
			sentAt: "2026-01-01T00:00:00.000Z",
		};
		const store = fakeStateStore({
			initial: {
				production: {
					environment: "production",
					resources: [gamePassCurrent()],
					unconfirmedPaidCreates: [universeHold],
					version: 1,
				},
			},
		});
		const result = await deployWith(
			{ environments: { production: {} }, passes: { "vip-pass": { retired: "untrack" } } },
			{ places: createFakeHttpClient(), store, universes: createFakeHttpClient() },
		);
		assert(result.success, JSON.stringify(result));

		expect(store.writes).not.toBeEmpty();
		expect(store.states.get("production")!.unconfirmedPaidCreates).toStrictEqual([
			universeHold,
		]);
	});
});
