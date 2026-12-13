import {
	asResourceKey,
	asRobloxAssetId,
	type BedrockState,
	createClackProgressAdapter,
	createPlaceDriver,
	createUniverseDriver,
	deploy,
	type DriverRegistry,
	type ProgressEvent,
	type ResourceCurrentState,
} from "@bedrock-rbx/core";
import { AssetsClient } from "@bedrock-rbx/ocale/assets";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import {
	createFakeHttpClient,
	type FakeHttpClient,
	validPlaceBody,
	validUniverseBody,
} from "@bedrock-rbx/ocale/testing";
import { UniversesClient } from "@bedrock-rbx/ocale/universes";

import { assert, describe, it, vi } from "vitest";

import { previewDiffAsync } from "#src/shell/preview-diff";
import {
	formRequestPartAsync,
	mockIconUpdate,
	mockLiveIcon,
	requestLines,
} from "#tests/helpers/asset-icon";
import { fakeClackPort } from "#tests/helpers/clack";
import { BADGE_TRAP } from "#tests/helpers/drivers";
import { environmentFrom } from "#tests/helpers/environment";
import { universeCurrent } from "#tests/helpers/resources";
import { fakeStateStore } from "#tests/helpers/state-store";

const UNIVERSE_ID = asRobloxAssetId("900");
const ROOT_PLACE_ID = asRobloxAssetId("901");
const CONFIG = { environments: { production: {} }, orphans: "retire" } as const;

const trap = {
	create() {
		throw new Error("Unexpected create");
	},
	retire() {
		throw new Error("Unexpected retire");
	},
};

interface Clients {
	readonly assets: FakeHttpClient;
	/** Places client of the place Driver, when it differs from `places`. */
	readonly placeDriver?: FakeHttpClient;
	readonly places: FakeHttpClient;
	readonly universes: FakeHttpClient;
}

function fakeClients(): Clients {
	return {
		assets: createFakeHttpClient(),
		places: createFakeHttpClient(),
		universes: createFakeHttpClient(),
	};
}

async function noFilesAsync(): Promise<never> {
	throw new Error("Retirement must not read files");
}

function registryFor(clients: Clients): DriverRegistry {
	const options = {
		credential: { apiKey: "fake", kind: "apiKey" as const },
		sleep: async () => {},
	};
	const places = new PlacesClient({ ...options, httpClient: clients.places });
	const assets = new AssetsClient({ ...options, httpClient: clients.assets });
	return {
		badge: BADGE_TRAP,
		developerProduct: trap,
		gamePass: trap,
		place: createPlaceDriver({
			client:
				clients.placeDriver === undefined
					? places
					: new PlacesClient({ ...options, httpClient: clients.placeDriver }),
			icon: { assets, universes: new UniversesClient(options) },
			readFile: noFilesAsync,
			universeId: UNIVERSE_ID,
		}),
		universe: createUniverseDriver({
			icon: { assets, readFile: noFilesAsync },
			places,
			universes: new UniversesClient({ ...options, httpClient: clients.universes }),
		}),
	};
}

function provisionedUniverse(): ResourceCurrentState<"universe"> {
	const { universeId: _named, ...fields } = universeCurrent({ displayName: "Arena" });
	return { ...fields, outputs: { rootPlaceId: ROOT_PLACE_ID, universeId: UNIVERSE_ID } };
}

function startPlace(): ResourceCurrentState<"place"> {
	return {
		key: asResourceKey("start"),
		description: undefined,
		displayName: "Start",
		fileHash: undefined,
		filePath: undefined,
		kind: "place",
		outputs: { placeId: ROOT_PLACE_ID, versionNumber: undefined },
		serverSize: undefined,
	};
}

function provisionedState(): BedrockState {
	return {
		environment: "production",
		resources: [provisionedUniverse(), startPlace()],
		version: 1,
	};
}

function mockRetireSteps(clients: Clients): void {
	clients.universes.mockResponse({ body: {}, status: 200 });
	mockIconUpdate(clients.assets, ROOT_PLACE_ID);
	clients.places.mockResponse({ body: validPlaceBody(), status: 200 });
}

function deployOptions(clients: Clients, state: BedrockState) {
	const store = fakeStateStore({ initial: { production: state } });
	return {
		options: {
			config: CONFIG,
			environment: "production",
			live: false,
			readFile: noFilesAsync,
			registry: registryFor(clients),
			statePort: store.port,
		},
		store,
	};
}

function stubRefusingFetch(onTestFinished: (callback: () => void) => void): Array<string> {
	const urls: Array<string> = [];
	vi.stubGlobal("fetch", async (input: string | URL) => {
		urls.push(String(input));
		return Response.json({ message: "refused" }, { status: 403 });
	});
	onTestFinished(() => {
		vi.unstubAllGlobals();
	});
	return urls;
}

describe("retiring a provisioned universe", () => {
	it("should set it private, remove its icon, rename its root place and drop its State entry", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const clients = fakeClients();
		mockRetireSteps(clients);
		const { options, store } = deployOptions(clients, provisionedState());

		const result = await deploy(options);

		assert(result.success, JSON.stringify(result));

		expect(store.states.get("production")).toStrictEqual({
			environment: "production",
			resources: [],
			version: 1,
		});
		expect(requestLines(clients.universes)).toStrictEqual([
			`POST /legacy-develop/v1/universes/${UNIVERSE_ID}/deactivate`,
		]);
		expect(requestLines(clients.assets)).toStrictEqual([
			`PATCH /assets/v1/assets/${ROOT_PLACE_ID}?updateMask=icon`,
			"GET /assets/v1/operations/op-update",
		]);
		await expect(formRequestPartAsync(clients.assets, 0)).resolves.toStrictEqual({
			assetId: ROOT_PLACE_ID,
			icon: "",
		});
		expect(
			clients.places.requests.map(({ request }) => [
				request.method,
				request.url,
				request.body,
			]),
		).toStrictEqual([
			[
				"PATCH",
				`/cloud/v2/universes/${UNIVERSE_ID}/places/${ROOT_PLACE_ID}?updateMask=displayName`,
				{ displayName: "[Retired] main" },
			],
		]);
	});

	it("should retire a universe a Deploy provisioned once config removes it", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const clients = fakeClients();
		clients.universes
			.mockApiError({ statusCode: 400 })
			.mockResponse({
				body: { rootPlaceId: Number(ROOT_PLACE_ID), universeId: Number(UNIVERSE_ID) },
				status: 200,
			})
			.mockResponse({
				body: validUniverseBody({
					path: `universes/${UNIVERSE_ID}`,
					rootPlace: `universes/${UNIVERSE_ID}/places/${ROOT_PLACE_ID}`,
				}),
				status: 200,
			});
		clients.places.mockResponse({ body: validPlaceBody(), status: 200 });
		const store = fakeStateStore();
		const options = {
			environment: "production",
			getEnv: environmentFrom({}),
			live: false,
			readFile: noFilesAsync,
			registry: registryFor(clients),
			statePort: store.port,
		};

		const provisioned = await deploy({
			...options,
			config: {
				...CONFIG,
				places: { start: { displayName: "Start" } },
				universe: { startPlace: "start", voiceChatEnabled: true },
			},
		});
		assert(provisioned.success, JSON.stringify(provisioned));

		mockRetireSteps(clients);
		const retired = await deploy({ ...options, config: CONFIG });
		assert(retired.success, JSON.stringify(retired));

		expect(requestLines(clients.universes).slice(3)).toStrictEqual([
			`POST /legacy-develop/v1/universes/${UNIVERSE_ID}/deactivate`,
		]);
		expect(store.states.get("production")!.resources).toStrictEqual([]);
	});

	it("should report that the retired universe stays live on Roblox", async ({ expect }) => {
		expect.hasAssertions();

		const clients = fakeClients();
		mockRetireSteps(clients);
		const { options } = deployOptions(clients, provisionedState());
		const clack = fakeClackPort();
		const clackProgress = createClackProgressAdapter({ clack });
		const events: Array<ProgressEvent> = [];

		const result = await deploy({
			...options,
			progress: {
				emit(event) {
					events.push(event);
					clackProgress.emit(event);
				},
			},
		});
		assert(result.success, JSON.stringify(result));

		expect(events).toContainEqual(
			expect.objectContaining({
				kind: "resourceOpSucceeded",
				opType: "retire",
				resourceKind: "universe",
				robloxId: UNIVERSE_ID,
				staysLive: true,
			}),
		);
		expect(clack.logSuccess).toHaveBeenCalledWith(
			`universe.main Arena (id ${UNIVERSE_ID}) retired; the universe stays live on Roblox: Open Cloud cannot delete it`,
		);
	});

	it("should keep the universe and its root place in State when a step fails, and retry next run", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const clients = fakeClients();
		clients.universes.mockResponse({ body: {}, status: 200 });
		clients.assets.mockApiError({
			code: "PERMISSION_DENIED",
			message: "Removal refused",
			statusCode: 403,
		});
		const prior = provisionedState();
		const { options, store } = deployOptions(clients, prior);

		const failed = await deploy(options);

		expect(failed).toMatchObject({ err: { kind: "applyFailed" }, success: false });
		expect(clients.places.requests).toStrictEqual([]);
		expect(store.states.get("production")!.resources).toStrictEqual(prior.resources);

		mockRetireSteps(clients);
		const retried = await deploy({ ...options, statePort: store.port });

		expect(retried).toMatchObject({ success: true });
		expect(store.states.get("production")!.resources).toStrictEqual([]);
	});

	it("should refuse to remove an adopted universe", async ({ expect }) => {
		expect.hasAssertions();

		const clients = fakeClients();
		const prior: BedrockState = {
			environment: "production",
			resources: [universeCurrent({ outputs: { rootPlaceId: ROOT_PLACE_ID } }), startPlace()],
			version: 1,
		};
		const { options, store } = deployOptions(clients, prior);

		const result = await deploy(options);

		expect(result).toMatchObject({
			err: {
				cause: {
					kind: "retirementRejected",
					message: "Universe removal is not available at this time.",
				},
				kind: "buildDesiredFailed",
			},
			success: false,
		});
		expect(store.writes).toStrictEqual([]);
	});

	it("should retire the universe State tracks when no registry is given", async ({
		expect,
		onTestFinished,
	}) => {
		expect.hasAssertions();

		const urls: Array<string> = [];
		vi.stubGlobal("fetch", async (input: string | URL) => {
			urls.push(String(input));
			return Response.json({ message: "refused" }, { status: 403 });
		});
		onTestFinished(() => {
			vi.unstubAllGlobals();
		});
		const store = fakeStateStore({ initial: { production: provisionedState() } });

		const result = await deploy({
			config: CONFIG,
			environment: "production",
			getEnv: environmentFrom({ BEDROCK_API_KEY: "rbx-test" }),
			live: false,
			readFile: noFilesAsync,
			statePort: store.port,
		});

		expect(result).toMatchObject({ err: { kind: "applyFailed" }, success: false });
		expect(urls).toStrictEqual([
			`https://apis.roblox.com/legacy-develop/v1/universes/${UNIVERSE_ID}/deactivate`,
		]);
		expect(store.states.get("production")!.resources).toHaveLength(2);
	});

	it("should refuse a provisioned universe removed from config as an orphan without the retire policy", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const clients = fakeClients();
		const { options, store } = deployOptions(clients, provisionedState());

		const result = await deploy({ ...options, config: { environments: { production: {} } } });

		expect(result).toMatchObject({
			err: {
				cause: {
					kind: "orphanRejected",
					orphans: [
						{ key: "main", kind: "universe" },
						{ key: "start", kind: "place" },
					],
				},
				kind: "buildDesiredFailed",
			},
			success: false,
		});
		expect(store.writes).toStrictEqual([]);
	});

	it("should refuse to retire the universe while config still declares its root place", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const clients = fakeClients();
		const { options, store } = deployOptions(clients, provisionedState());

		const result = await deploy({
			...options,
			config: { ...CONFIG, places: { start: { displayName: "Start" } } },
		});

		expect(result).toMatchObject({
			err: {
				cause: { key: "main", kind: "retirementRejected" },
				kind: "buildDesiredFailed",
			},
			success: false,
		});
		expect(store.writes).toStrictEqual([]);
		expect(clients.universes.requests).toBeEmpty();
		expect(clients.places.requests).toBeEmpty();
	});

	it("should retire the universe after the live check reads it", async ({ expect }) => {
		expect.hasAssertions();

		const clients = fakeClients();
		clients.universes.mockResponse({
			body: validUniverseBody({
				path: `universes/${UNIVERSE_ID}`,
				rootPlace: `universes/${UNIVERSE_ID}/places/${ROOT_PLACE_ID}`,
			}),
			status: 200,
		});
		clients.places.mockResponse({
			body: validPlaceBody({ path: `universes/${UNIVERSE_ID}/places/${ROOT_PLACE_ID}` }),
			status: 200,
		});
		mockLiveIcon(clients.assets, undefined);
		mockLiveIcon(clients.assets, undefined);
		mockRetireSteps(clients);
		const { options, store } = deployOptions(clients, provisionedState());

		const result = await deploy({ ...options, live: true });

		expect(result).toMatchObject({ success: true });
		expect(requestLines(clients.universes)).toStrictEqual([
			`GET /cloud/v2/universes/${UNIVERSE_ID}`,
			`POST /legacy-develop/v1/universes/${UNIVERSE_ID}/deactivate`,
		]);
		expect(store.states.get("production")!.resources).toStrictEqual([]);
	});

	it("should keep the universe in State when the root place rename fails", async ({ expect }) => {
		expect.hasAssertions();

		const clients = fakeClients();
		clients.universes.mockResponse({ body: {}, status: 200 });
		mockIconUpdate(clients.assets, ROOT_PLACE_ID);
		clients.places.mockApiError({
			code: "PERMISSION_DENIED",
			message: "Rename refused",
			statusCode: 403,
		});
		const prior = provisionedState();
		const { options, store } = deployOptions(clients, prior);

		const result = await deploy(options);

		expect(result).toMatchObject({ err: { kind: "applyFailed" }, success: false });
		expect(store.states.get("production")!.resources).toStrictEqual(prior.resources);
	});

	it("should keep the universe and a place whose retirement fails, and retire the universe again next run", async ({
		expect,
		onTestFinished,
	}) => {
		expect.hasAssertions();

		const placeDriver = createFakeHttpClient().mockApiError({
			code: "PERMISSION_DENIED",
			message: "Read refused",
			statusCode: 403,
		});
		const clients = { ...fakeClients(), placeDriver };
		mockRetireSteps(clients);
		const other: ResourceCurrentState<"place"> = {
			...startPlace(),
			key: asResourceKey("arena"),
			outputs: { placeId: asRobloxAssetId("902"), versionNumber: undefined },
		};
		const { options, store } = deployOptions(clients, {
			environment: "production",
			resources: [other, provisionedUniverse(), startPlace()],
			version: 1,
		});

		const result = await deploy(options);

		expect(result).toMatchObject({ err: { kind: "applyFailed" }, success: false });
		expect(requestLines(placeDriver)).toStrictEqual([
			`GET /cloud/v2/universes/${UNIVERSE_ID}/places/902`,
		]);
		expect(store.states.get("production")!.resources).toStrictEqual([
			other,
			provisionedUniverse(),
		]);

		const urls = stubRefusingFetch(onTestFinished);
		const next = await deploy({
			config: CONFIG,
			environment: "production",
			getEnv: environmentFrom({ BEDROCK_API_KEY: "rbx-test" }),
			live: false,
			readFile: noFilesAsync,
			statePort: store.port,
		});

		expect(next).toMatchObject({ err: { kind: "applyFailed" }, success: false });
		expect(urls).toContain(
			`https://apis.roblox.com/legacy-develop/v1/universes/${UNIVERSE_ID}/deactivate`,
		);
	});
});

const RETIREMENT_LISTS = new Map<string, unknown>([
	["/developer-products/", { developerProducts: [] }],
	["/game-passes/", { gamePasses: [] }],
	["/places/", validPlaceBody()],
	["badges.roblox.com", { data: [] }],
]);

function retirementOpenCloudBody(url: string): unknown {
	const list = [...RETIREMENT_LISTS].find(([part]) => url.includes(part));
	return (
		list?.[1] ??
		validUniverseBody({
			path: `universes/${UNIVERSE_ID}`,
			rootPlace: `universes/${UNIVERSE_ID}/places/${ROOT_PLACE_ID}`,
		})
	);
}

function stubRetirementOpenCloud(onTestFinished: (callback: () => void) => void): Array<string> {
	const urls: Array<string> = [];
	vi.stubGlobal("fetch", async (input: Request | string) => {
		const url = typeof input === "string" ? input : input.url;
		urls.push(url);
		return Response.json(retirementOpenCloudBody(url));
	});
	onTestFinished(() => {
		vi.unstubAllGlobals();
	});
	return urls;
}

async function previewRetirementAsync(state: BedrockState) {
	return previewDiffAsync({
		config: CONFIG,
		environment: "production",
		getEnv: environmentFrom({ BEDROCK_API_KEY: "rbx-test" }),
		statePort: fakeStateStore({ initial: { production: state } }).port,
	});
}

describe("previewing the retirement of a provisioned universe", () => {
	it("should read the universe State tracks with BEDROCK_API_KEY and plan its retirement", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const urls = stubRetirementOpenCloud(onTestFinished);
		const result = await previewRetirementAsync(provisionedState());
		assert(result.success, JSON.stringify(result));

		expect(urls).toContain(`https://apis.roblox.com/cloud/v2/universes/${UNIVERSE_ID}`);
		expect(result.data.liveCheck!.checkedKinds).toContain("universe");
		expect(result.data.ops).toContainEqual(
			expect.objectContaining({ key: "main", type: "retire" }),
		);
	});

	it("should refuse to remove an adopted universe and read nothing", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const urls = stubRetirementOpenCloud(onTestFinished);
		const result = await previewRetirementAsync({
			environment: "production",
			resources: [universeCurrent({ outputs: { rootPlaceId: ROOT_PLACE_ID } }), startPlace()],
			version: 1,
		});

		expect(result).toStrictEqual({
			err: {
				cause: {
					key: "main",
					kind: "retirementRejected",
					message: "Universe removal is not available at this time.",
				},
				kind: "buildDesiredFailed",
			},
			success: false,
		});
		expect(urls).toBeEmpty();
	});
});
