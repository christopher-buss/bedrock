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
import type { ProgressEvent } from "#src/ports/progress-port";
import { previewDiffAsync } from "#src/shell/preview-diff";
import { requestLines } from "#tests/helpers/asset-icon";
import { environmentFrom } from "#tests/helpers/environment";
import { type FakeStateStore, fakeStateStore } from "#tests/helpers/state-store";

const NEW_UNIVERSE_ID = "900";
const ROOT_PLACE_ID = "901";
const CREATE_URL = "POST /universes/v1/universes/create";
const PLACE_CREATE_URL = `POST /universes/v1/user/universes/${NEW_UNIVERSE_ID}/places`;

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

const DISPLAY_NAMES: Config = {
	environments: { production: {} },
	places: { start: { displayName: "Start" } },
	universe: { displayName: "Game", startPlace: "start" },
};

const EMPTY_LISTS = new Map<string, unknown>([
	["/developer-products/", { developerProducts: [] }],
	["/game-passes/", { gamePasses: [] }],
	["/places/", validPlaceBody()],
	["badges.roblox.com", { data: [] }],
]);

function openCloudBody(url: string): unknown {
	const list = [...EMPTY_LISTS].find(([part]) => url.includes(part));
	return list === undefined ? universeBody() : list[1];
}

function stubOpenCloud(onTestFinished: (callback: () => void) => void): Array<string> {
	const urls: Array<string> = [];
	vi.stubGlobal("fetch", async (input: Request | string) => {
		const url = typeof input === "string" ? input : input.url;
		urls.push(url);
		return Response.json(openCloudBody(url));
	});
	onTestFinished(() => {
		vi.unstubAllGlobals();
	});
	return urls;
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

		const universes = checkedUniverses()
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

describe("binding the start place to the universe's root place", () => {
	function namedConfig(): Config {
		return {
			environments: { production: {} },
			places: { start: { displayName: "Start" } },
			universe: { startPlace: "start", universeId: NEW_UNIVERSE_ID },
		};
	}

	it("should update the root place, never create a place, when the universe names its universeId", async ({
		expect,
	}) => {
		expect.assertions(3);

		const universes = createFakeHttpClient()
			.mockResponse({ body: universeBody(), status: 200 })
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });
		const store = fakeStateStore();

		const result = await deploy(deployOptions(namedConfig(), { places, store, universes }));
		assert(result.success, JSON.stringify(result));

		expect(requestLines(places)).not.toContain(PLACE_CREATE_URL);
		expect(requestLines(places)).toStrictEqual([
			`PATCH /cloud/v2/universes/${NEW_UNIVERSE_ID}/places/${ROOT_PLACE_ID}?updateMask=displayName`,
		]);
		expect(
			store.states.get("production")!.resources.filter(({ kind }) => kind === "place"),
		).toStrictEqual([
			expect.objectContaining({
				key: "start",
				outputs: { placeId: ROOT_PLACE_ID, versionNumber: undefined },
			}),
		]);
	});

	it("should preview an update of the root place, not a place create", async ({ expect }) => {
		expect.assertions(1);

		const universes = createFakeHttpClient()
			.mockResponse({ body: universeBody(), status: 200 })
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });

		const result = await previewDiffAsync({
			...deployOptions(namedConfig(), { places, universes }),
			live: true,
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.ops.filter(({ key }) => key === "start")).toStrictEqual([
			expect.objectContaining({ type: "update" }),
		]);
	});

	it("should read the root place with BEDROCK_API_KEY before the first preview", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const urls = stubOpenCloud(onTestFinished);

		const result = await previewDiffAsync({
			config: namedConfig(),
			environment: "production",
			getEnv: environmentFrom({ BEDROCK_API_KEY: "rbx-test" }),
			statePort: fakeStateStore().port,
		});
		assert(result.success, JSON.stringify(result));

		expect(urls[0]).toBe(`https://apis.roblox.com/cloud/v2/universes/${NEW_UNIVERSE_ID}`);
		expect(result.data.ops.filter(({ key }) => key === "start")).toStrictEqual([
			expect.objectContaining({ type: "update" }),
		]);
	});

	it("should read nothing before the first preview of a universe bedrock provisions", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const urls = stubOpenCloud(onTestFinished);

		const result = await previewDiffAsync({
			config: provisionConfig({ voiceChatEnabled: undefined }),
			environment: "production",
			getEnv: environmentFrom({ BEDROCK_API_KEY: "rbx-test" }),
			statePort: fakeStateStore().port,
		});
		assert(result.success, JSON.stringify(result));

		expect(urls).toBeEmpty();
	});

	it("should stop the preview when the universe cannot be read for its root place", async ({
		expect,
	}) => {
		expect.assertions(1);

		const universes = createFakeHttpClient().mockApiError({ statusCode: 403 });

		const result = await previewDiffAsync({
			...deployOptions(namedConfig(), { places: createFakeHttpClient(), universes }),
			live: true,
		});

		expect(result).toMatchObject({
			err: { kind: "liveCheckFailed", resourceKind: "universe" },
			success: false,
		});
	});

	it("should bind the start place to the root place of the universe State tracks in a preview", async ({
		expect,
	}) => {
		expect.assertions(1);

		const store = fakeStateStore();
		const universes = createFakeHttpClient()
			.mockResponse({ body: universeBody(), status: 200 })
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient();
		const first = await deploy(
			deployOptions(
				{ environments: { production: {} }, universe: { universeId: NEW_UNIVERSE_ID } },
				{ places, store, universes },
			),
		);
		assert(first.success, JSON.stringify(first));

		universes.mockResponse({ body: universeBody(), status: 200 });
		places.mockResponse({ body: validPlaceBody(), status: 200 });
		const result = await previewDiffAsync({
			...deployOptions(namedConfig(), { places, store, universes }),
			live: true,
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.ops.filter(({ key }) => key === "start")).toStrictEqual([
			expect.objectContaining({ type: "update" }),
		]);
	});

	it("should read nothing before the first preview when the start place names its placeId", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const urls = stubOpenCloud(onTestFinished);

		const result = await previewDiffAsync({
			config: {
				environments: { production: { places: { start: { placeId: ROOT_PLACE_ID } } } },
				places: { start: {} },
				universe: { startPlace: "start", universeId: NEW_UNIVERSE_ID },
			},
			environment: "production",
			getEnv: environmentFrom({ BEDROCK_API_KEY: "rbx-test" }),
			statePort: fakeStateStore().port,
		});
		assert(result.success, JSON.stringify(result));

		expect(urls).toBeEmpty();
		expect(result.data.liveCheck!.checkedKinds).toBeEmpty();
	});
});

describe("previewing a universe bedrock provisioned", () => {
	it("should read the universe State tracks with BEDROCK_API_KEY after the first Deploy", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const store = fakeStateStore();
		const universes = checkedUniverses()
			.mockResponse(created())
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });
		const first = await deploy(deployOptions(provisionConfig(), { places, store, universes }));
		assert(first.success, JSON.stringify(first));

		const urls = stubOpenCloud(onTestFinished);
		const result = await previewDiffAsync({
			config: provisionConfig(),
			environment: "production",
			getEnv: environmentFrom({ BEDROCK_API_KEY: "rbx-test" }),
			statePort: store.port,
		});
		assert(result.success, JSON.stringify(result));

		expect(urls).toContain(`https://apis.roblox.com/cloud/v2/universes/${NEW_UNIVERSE_ID}`);
		expect(result.data.liveCheck!.checkedKinds).toContain("universe");
	});

	it("should preview the first Deploy with supplied readers when the universe and start place share a field", async ({
		expect,
	}) => {
		expect.assertions(1);

		const result = await previewDiffAsync({
			...deployOptions(DISPLAY_NAMES, {
				places: createFakeHttpClient(),
				universes: createFakeHttpClient(),
			}),
			live: true,
		});

		expect(result.success).toBeTrue();
	});

	it("should read nothing before the first preview with BEDROCK_API_KEY when the universe and start place share a field", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const urls = stubOpenCloud(onTestFinished);
		const result = await previewDiffAsync({
			config: DISPLAY_NAMES,
			environment: "production",
			getEnv: environmentFrom({ BEDROCK_API_KEY: "rbx-test" }),
			statePort: fakeStateStore().port,
		});

		expect(result.success).toBeTrue();
		expect(urls).toBeEmpty();
	});
});

describe("the universe winning on a provisioned start place", () => {
	it("should write the universe display name once and skip the start place's own", async ({
		expect,
	}) => {
		expect.assertions(2);

		const universes = checkedUniverses()
			.mockResponse(created())
			.mockResponse({ body: universeBody(), status: 200 })
			.mockResponse({ body: universeBody(), status: 200 });
		const places = createFakeHttpClient()
			.mockResponse({ body: validPlaceBody(), status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const events: Array<ProgressEvent> = [];

		const result = await deploy({
			...deployOptions(DISPLAY_NAMES, { places, universes }),
			progress: {
				emit(event) {
					events.push(event);
				},
			},
		});
		assert(result.success, JSON.stringify(result));

		expect(
			places.requests
				.filter(({ request }) => request.method === "PATCH")
				.map(({ request }) => request.body),
		).toStrictEqual([{ displayName: "Game" }]);
		expect(events.filter(({ kind }) => kind === "startPlaceFieldSkipped")).toStrictEqual([
			{
				key: "start",
				environment: "production",
				field: "displayName",
				kind: "startPlaceFieldSkipped",
			},
		]);
	});
});
