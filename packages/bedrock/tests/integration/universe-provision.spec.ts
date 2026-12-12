import {
	asRobloxAssetId,
	createGamePassDriver,
	createPlaceDriver,
	createUniverseDriver,
	deploy,
	type DriverRegistry,
} from "@bedrock-rbx/core";
import { AssetsClient } from "@bedrock-rbx/ocale/assets";
import { GamePassesClient } from "@bedrock-rbx/ocale/game-passes";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import {
	createFakeHttpClient,
	type FakeHttpClient,
	validGamePassBody,
	validPlaceBody,
	validUniverseBody,
} from "@bedrock-rbx/ocale/testing";
import { UniversesClient } from "@bedrock-rbx/ocale/universes";

import { assert, describe, it, vi } from "vitest";

import type { Config } from "#src/core/schema";
import { requestLines } from "#tests/helpers/asset-icon";
import { environmentFrom } from "#tests/helpers/environment";
import { type FakeStateStore, fakeStateStore } from "#tests/helpers/state-store";

const NEW_UNIVERSE_ID = "900";
const ROOT_PLACE_ID = "901";
const CREATE_URL = "POST /universes/v1/universes/create";

const trap = {
	create() {
		throw new Error("Unexpected create");
	},
	retire() {
		throw new Error("Unexpected retire");
	},
};

interface Clients {
	readonly passes?: FakeHttpClient;
	readonly places: FakeHttpClient;
	readonly universes: FakeHttpClient;
}

interface Fixture extends Clients {
	readonly store?: FakeStateStore;
}

function registryFor(clients: Clients): DriverRegistry {
	const options = {
		credential: { apiKey: "fake", kind: "apiKey" as const },
		sleep: async () => {},
	};
	const universeId = asRobloxAssetId(NEW_UNIVERSE_ID);
	const places = new PlacesClient({ ...options, httpClient: clients.places });
	return {
		badge: trap,
		developerProduct: trap,
		gamePass:
			clients.passes === undefined
				? trap
				: createGamePassDriver({
						assets: new AssetsClient({
							...options,
							httpClient: createFakeHttpClient(),
						}),
						client: new GamePassesClient({ ...options, httpClient: clients.passes }),
						readFile: async () => new Uint8Array(),
						universeId,
					}),
		place: createPlaceDriver({
			client: places,
			readFile: async () => new Uint8Array(),
			universeId,
		}),
		universe: createUniverseDriver({
			places,
			universes: new UniversesClient({ ...options, httpClient: clients.universes }),
		}),
	};
}

/**
 * A universes client whose first reply rejects the key check as invalid.
 *
 * @returns The fake client, ready for the replies after the check.
 */
function checkedUniverses(): FakeHttpClient {
	return createFakeHttpClient().mockApiError({ statusCode: 400 });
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

function provisionConfig(universe: Record<string, unknown> = {}): Config {
	return {
		environments: { production: {} },
		places: { start: { displayName: "Start" } },
		universe: { startPlace: "start", voiceChatEnabled: true, ...universe },
	};
}

function deployOptions(config: Config, { store = fakeStateStore(), ...clients }: Fixture) {
	return {
		config,
		environment: "production",
		getEnv: environmentFrom({}),
		live: false,
		readFile: async () => new Uint8Array(),
		registry: registryFor(clients),
		statePort: store.port,
	};
}

describe("provisioning a universe", () => {
	it("should create the universe from Baseplate, give the start place its root place, and record both IDs", async ({
		expect,
	}) => {
		expect.assertions(4);

		const universes = checkedUniverses()
			.mockResponse(created())
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });
		const store = fakeStateStore();

		const result = await deploy(deployOptions(provisionConfig(), { places, store, universes }));
		assert(result.success, JSON.stringify(result));

		expect(requestLines(universes)).toStrictEqual([
			CREATE_URL,
			CREATE_URL,
			`PATCH /cloud/v2/universes/${NEW_UNIVERSE_ID}?updateMask=voiceChatEnabled`,
		]);
		expect(universes.requests[1]!.request.body).toStrictEqual({ templatePlaceId: 95206881 });
		expect(requestLines(places)).toStrictEqual([
			`PATCH /cloud/v2/universes/${NEW_UNIVERSE_ID}/places/${ROOT_PLACE_ID}?updateMask=displayName`,
		]);
		expect(store.states.get("production")!.resources).toStrictEqual([
			expect.objectContaining({
				kind: "universe",
				outputs: { rootPlaceId: ROOT_PLACE_ID, universeId: NEW_UNIVERSE_ID },
			}),
			expect.objectContaining({
				key: "start",
				kind: "place",
				outputs: { placeId: ROOT_PLACE_ID, versionNumber: undefined },
			}),
		]);
	});

	it("should create the universe for the declared group and copy the start place's template", async ({
		expect,
	}) => {
		expect.assertions(2);

		const universes = checkedUniverses()
			.mockResponse(created())
			.mockResponse({
				body: validUniverseBody({
					group: "groups/55",
					path: `universes/${NEW_UNIVERSE_ID}`,
					rootPlace: `universes/${NEW_UNIVERSE_ID}/places/${ROOT_PLACE_ID}`,
					user: undefined,
				}),
				status: 200,
			})
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });
		const config: Config = {
			...provisionConfig({ groupId: "55" }),
			places: { start: { displayName: "Start", templatePlaceId: "4711" } },
		};

		const result = await deploy(deployOptions(config, { places, universes }));
		assert(result.success, JSON.stringify(result));

		expect(requestLines(universes)[1]).toBe(`${CREATE_URL}?groupId=55`);
		expect(universes.requests[1]!.request.body).toStrictEqual({ templatePlaceId: 4711 });
	});

	it("should create passes against the new universe in the same Deploy", async ({ expect }) => {
		expect.assertions(1);

		const universes = checkedUniverses()
			.mockResponse(created())
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });
		const passes = createFakeHttpClient().mockResponse({
			body: validGamePassBody({ gamePassId: 31 }),
			status: 200,
		});
		const config: Config = {
			...provisionConfig(),
			passes: { vip: { name: "VIP", description: "Grants VIP perks." } },
		};

		const result = await deploy(deployOptions(config, { passes, places, universes }));
		assert(result.success, JSON.stringify(result));

		expect(requestLines(passes)).toStrictEqual([
			`POST /game-passes/v1/universes/${NEW_UNIVERSE_ID}/game-passes`,
		]);
	});

	it("should plan no universe create on the next Deploy", async ({ expect }) => {
		expect.assertions(2);

		const universes = checkedUniverses()
			.mockResponse(created())
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });
		const store = fakeStateStore();
		const first = await deploy(deployOptions(provisionConfig(), { places, store, universes }));
		assert(first.success, JSON.stringify(first));

		universes.mockResponse({ body: universeBody(), status: 200 });
		const second = await deploy(
			deployOptions(provisionConfig({ voiceChatEnabled: false }), {
				places,
				store,
				universes,
			}),
		);
		assert(second.success, JSON.stringify(second));

		expect(requestLines(universes).slice(3)).toStrictEqual([
			`PATCH /cloud/v2/universes/${NEW_UNIVERSE_ID}?updateMask=voiceChatEnabled`,
		]);
		expect(store.states.get("production")!.resources[0]!.outputs).toStrictEqual(
			expect.objectContaining({ universeId: NEW_UNIVERSE_ID }),
		);
	});

	it("should keep the universe provisioned in State after its first Deploy", async ({
		expect,
	}) => {
		expect.assertions(2);

		const universes = createFakeHttpClient()
			.mockResponse(created())
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });
		const store = fakeStateStore();

		const result = await deploy(deployOptions(provisionConfig(), { places, store, universes }));
		assert(result.success, JSON.stringify(result));

		const universe = store.states.get("production")!.resources[0]!;

		expect(universe).not.toHaveProperty("universeId");
		expect(universe.outputs).toStrictEqual(
			expect.objectContaining({ universeId: NEW_UNIVERSE_ID }),
		);
	});

	it("should deploy the adopted Environment of a config whose other Environment provisions without startPlace", async ({
		expect,
	}) => {
		expect.assertions(3);

		const config: Config = {
			environments: {
				production: { universe: { universeId: NEW_UNIVERSE_ID } },
				staging: {},
			},
			universe: { voiceChatEnabled: true },
		};
		const universes = createFakeHttpClient().mockResponse({
			body: universeBody(),
			status: 200,
		});
		const places = createFakeHttpClient();

		const adopted = await deploy(deployOptions(config, { places, universes }));
		const provisioned = await deploy({
			...deployOptions(config, { places, universes }),
			environment: "staging",
		});

		expect(adopted.success).toBeTrue();
		expect(requestLines(universes)).toStrictEqual([
			`PATCH /cloud/v2/universes/${NEW_UNIVERSE_ID}?updateMask=voiceChatEnabled`,
		]);
		expect(provisioned).toStrictEqual({
			err: {
				environment: "staging",
				kind: "incompleteUniverseEntry",
				missingField: "startPlace",
			},
			success: false,
		});
	});

	it("should stop before any Operation when Roblox refuses the create", async ({ expect }) => {
		expect.assertions(3);

		const universes = checkedUniverses().mockApiError({ statusCode: 403 });
		const places = createFakeHttpClient();
		const store = fakeStateStore();

		const result = await deploy(deployOptions(provisionConfig(), { places, store, universes }));
		assert(!result.success);

		expect(result.err.kind).toBe("universeProvisionFailed");
		expect(places.requests).toHaveLength(0);
		expect(store.states.has("production")).toBeFalse();
	});

	it("should create the universe with BEDROCK_API_KEY when no registry is given", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const urls: Array<string> = [];
		vi.stubGlobal("fetch", async (input: string | URL) => {
			urls.push(String(input));
			return Response.json({ message: "refused" }, { status: 403 });
		});
		onTestFinished(() => {
			vi.unstubAllGlobals();
		});

		const result = await deploy({
			config: provisionConfig(),
			environment: "production",
			getEnv: environmentFrom({ BEDROCK_API_KEY: "rbx-test" }),
			live: false,
			readFile: async () => new Uint8Array(),
			statePort: fakeStateStore().port,
		});
		assert(!result.success);

		expect(result.err).toMatchObject({ kind: "createKeyRejected", resourceKind: "universe" });
		expect(urls).toStrictEqual(["https://apis.roblox.com/universes/v1/universes/create"]);
	});
});
