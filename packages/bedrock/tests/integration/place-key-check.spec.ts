import {
	asResourceKey,
	asRobloxAssetId,
	type CreateKeyCheckInconclusiveEvent,
	createPlaceDriver,
	deploy,
	type DriverRegistry,
	type ProgressEvent,
	type ProgressPort,
	provision,
	publish,
} from "@bedrock-rbx/core";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import {
	createFakeHttpClient,
	type FakeHttpClient,
	validPlaceBody,
} from "@bedrock-rbx/ocale/testing";

import { assert, describe, it } from "vitest";

import type { Config } from "#src/core/schema";
import { requestLines } from "#tests/helpers/asset-icon";
import { placeCurrent } from "#tests/helpers/resources";
import { fakeStateStore } from "#tests/helpers/state-store";

const UNIVERSE_ID = "123";
const RBXL_BYTES = new Uint8Array([
	0x3c, 0x72, 0x6f, 0x62, 0x6c, 0x6f, 0x78, 0x21, 0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const NEW_PLACE_ID = "777";
const CREATE_URL = `POST /universes/v1/user/universes/${UNIVERSE_ID}/places`;
const PATCH_URL = `PATCH /cloud/v2/universes/${UNIVERSE_ID}/places/${NEW_PLACE_ID}?updateMask=displayName`;

const trap = {
	create() {
		throw new Error("Unexpected create");
	},
	retire() {
		throw new Error("Unexpected retire");
	},
};

function registryFor(
	http: FakeHttpClient,
	readFile: () => Promise<Uint8Array> = async () => new Uint8Array(),
): DriverRegistry {
	return {
		badge: trap,
		developerProduct: trap,
		gamePass: trap,
		place: createPlaceDriver({
			client: new PlacesClient({
				credential: { apiKey: "fake", kind: "apiKey" },
				httpClient: http,
				sleep: async () => {},
			}),
			readFile,
			universeId: asRobloxAssetId(UNIVERSE_ID),
		}),
		universe: trap,
	};
}

const LOBBY: Config = {
	environments: { production: {} },
	places: { lobby: { displayName: "Lobby" } },
};

function recordingProgress(): {
	readonly events: ReadonlyArray<ProgressEvent>;
	readonly progress: ProgressPort;
} {
	const events: Array<ProgressEvent> = [];
	return {
		events,
		progress: {
			emit(event) {
				events.push(event);
			},
		},
	};
}

function inconclusiveChecks(
	events: ReadonlyArray<ProgressEvent>,
): ReadonlyArray<CreateKeyCheckInconclusiveEvent> {
	return events.filter((event): event is CreateKeyCheckInconclusiveEvent => {
		return event.kind === "createKeyCheckInconclusive";
	});
}

function mockCreate(http: FakeHttpClient): FakeHttpClient {
	return http
		.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
		.mockResponse({ body: validPlaceBody(), status: 200 });
}

describe("checking the API key before the first place create", () => {
	it("should send one create with an invalid template before the creates, and go on when Roblox rejects it as invalid", async ({
		expect,
	}) => {
		expect.assertions(3);

		const http = mockCreate(
			createFakeHttpClient().mockApiError({
				message: "Invalid Template Place Id",
				statusCode: 400,
			}),
		);
		const { events, progress } = recordingProgress();

		const result = await deploy({
			config: LOBBY,
			environment: "production",
			progress,
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: fakeStateStore().port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestLines(http)).toStrictEqual([CREATE_URL, CREATE_URL, PATCH_URL]);
		expect(http.requests[0]!.request.body).toStrictEqual({});
		expect(events.map(({ kind }) => kind)).not.toContain("createKeyCheckInconclusive");
	});

	it("should send no check when every place names a placeId", async ({ expect }) => {
		expect.assertions(1);

		const http = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });

		const result = await deploy({
			config: {
				...LOBBY,
				environments: { production: { places: { lobby: { placeId: NEW_PLACE_ID } } } },
			},
			environment: "production",
			live: false,
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: fakeStateStore().port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestLines(http)).toStrictEqual([PATCH_URL]);
	});

	it("should send no check when the provisioned place is already tracked", async ({ expect }) => {
		expect.assertions(1);

		const http = mockCreate(
			createFakeHttpClient().mockApiError({ statusCode: 400 }),
		).mockResponse({
			body: validPlaceBody(),
			status: 200,
		});
		const store = fakeStateStore();
		async function deployLobby(displayName: string) {
			return deploy({
				config: { ...LOBBY, places: { lobby: { displayName } } },
				environment: "production",
				live: false,
				readFile: async () => new Uint8Array(),
				registry: registryFor(http),
				statePort: store.port,
			});
		}

		const first = await deployLobby("Lobby");
		assert(first.success, JSON.stringify(first));
		const second = await deployLobby("Lobby 2");
		assert(second.success, JSON.stringify(second));

		expect(requestLines(http).slice(3)).toStrictEqual([PATCH_URL]);
	});

	it("should check the key without reading a place file the build has not made yet", async ({
		expect,
	}) => {
		expect.assertions(2);

		const http = mockCreate(createFakeHttpClient().mockApiError({ statusCode: 400 }));
		async function readFile(): Promise<Uint8Array> {
			throw new Error("not built yet");
		}

		const result = await provision({
			config: { ...LOBBY, places: { lobby: { filePath: "build/lobby.rbxl" } } },
			environment: "production",
			live: false,
			readFile,
			registry: registryFor(http),
			statePort: fakeStateStore().port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestLines(http).slice(0, 2)).toStrictEqual([CREATE_URL, CREATE_URL]);
		expect(http.requests[0]!.request.body).toStrictEqual({});
	});

	it("should send no check when the Diff cannot be planned", async ({ expect }) => {
		expect.assertions(2);

		const http = createFakeHttpClient();

		const result = await deploy({
			config: {
				environments: { production: { places: { adopted: { placeId: "4711" } } } },
				places: { "adopted": {}, "lobby": {}, "start-place": { retired: true } },
			},
			environment: "production",
			live: false,
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: fakeStateStore({
				initial: {
					production: {
						environment: "production",
						resources: [
							{
								key: asResourceKey("start-place"),
								description: undefined,
								displayName: undefined,
								fileHash: undefined,
								filePath: undefined,
								kind: "place",
								outputs: {
									placeId: asRobloxAssetId("4711"),
									versionNumber: undefined,
								},
								placeId: asRobloxAssetId("4711"),
								serverSize: undefined,
							},
						],
						version: 1,
					},
				},
			}).port,
		});

		expect(result).toMatchObject({
			err: { cause: { kind: "retirementRejected" }, kind: "buildDesiredFailed" },
			success: false,
		});
		expect(http.requests).toStrictEqual([]);
	});

	it("should send one check when a provisioned place is created next to an adopted one", async ({
		expect,
	}) => {
		expect.assertions(1);

		const http = mockCreate(
			createFakeHttpClient().mockApiError({ statusCode: 400 }),
		).mockResponse({
			body: validPlaceBody(),
			status: 200,
		});

		const result = await deploy({
			config: {
				environments: { production: { places: { hub: { placeId: "4711" } } } },
				places: { hub: { displayName: "Hub" }, lobby: { displayName: "Lobby" } },
			},
			environment: "production",
			live: false,
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: fakeStateStore().port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestLines(http).filter((line) => line === CREATE_URL)).toHaveLength(2);
	});

	it("should send no check when the only create adopts a place", async ({ expect }) => {
		expect.assertions(1);

		const http = mockCreate(
			createFakeHttpClient().mockApiError({ statusCode: 400 }),
		).mockResponse({
			body: validPlaceBody(),
			status: 200,
		});
		const store = fakeStateStore();
		async function deployWith(config: Config) {
			return deploy({
				config,
				environment: "production",
				live: false,
				readFile: async () => new Uint8Array(),
				registry: registryFor(http),
				statePort: store.port,
			});
		}

		const first = await deployWith(LOBBY);
		assert(first.success, JSON.stringify(first));
		const second = await deployWith({
			environments: { production: { places: { hub: { placeId: "4711" } } } },
			places: { hub: { displayName: "Hub" }, lobby: { displayName: "Lobby" } },
		});
		assert(second.success, JSON.stringify(second));

		expect(requestLines(http).slice(3)).toStrictEqual([
			"PATCH /cloud/v2/universes/123/places/4711?updateMask=displayName",
		]);
	});

	it("should send no check when publish only uploads the places that owe a rebuild", async ({
		expect,
	}) => {
		expect.assertions(1);

		const http = createFakeHttpClient().mockResponse({
			body: { versionNumber: 2 },
			status: 200,
		});
		async function bytes(): Promise<Uint8Array> {
			return RBXL_BYTES;
		}

		const result = await publish({
			config: {
				environments: { production: { places: { "start-place": { placeId: "4711" } } } },
				places: { "lobby": {}, "start-place": { filePath: "places/start.rbxl" } },
			},
			environment: "production",
			live: false,
			readFile: bytes,
			registry: registryFor(http, bytes),
			statePort: fakeStateStore({
				initial: {
					production: {
						environment: "production",
						pendingRebuild: new Set([asResourceKey("start-place")]),
						resources: [placeCurrent()],
						version: 1,
					},
				},
			}).port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestLines(http)).toStrictEqual([
			`POST /universes/v1/${UNIVERSE_ID}/places/4711/versions?versionType=Published`,
		]);
	});

	it("should fail the run before any Operation when the API key may not create places", async ({
		expect,
	}) => {
		expect.assertions(3);

		const http = createFakeHttpClient().mockApiError({ statusCode: 403 });
		const store = fakeStateStore();

		const result = await deploy({
			config: LOBBY,
			environment: "production",
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: store.port,
		});

		assert(!result.success);
		assert(result.err.kind === "createKeyRejected");

		expect(result.err.cause.requiredScopes).toStrictEqual(["universe.place:write"]);
		expect(requestLines(http)).toStrictEqual([CREATE_URL]);
		expect(store.writes).toStrictEqual([]);
	});

	it.for([
		["a 401", (http: FakeHttpClient) => http.mockApiError({ statusCode: 401 }), 401],
		["a bare 500", (http: FakeHttpClient) => http.mockApiError({ statusCode: 500 }), 500],
	] as const)(
		"should warn and go on with the creates when the check gets %s",
		async ([, reply, statusCode], { expect }) => {
			expect.assertions(2);

			const http = mockCreate(reply(createFakeHttpClient()));
			const { events, progress } = recordingProgress();

			const result = await deploy({
				config: LOBBY,
				environment: "production",
				progress,
				readFile: async () => new Uint8Array(),
				registry: registryFor(http),
				statePort: fakeStateStore().port,
			});
			assert(result.success, JSON.stringify(result));

			expect(requestLines(http)).toStrictEqual([CREATE_URL, CREATE_URL, PATCH_URL]);
			expect(inconclusiveChecks(events)).toMatchObject([
				{
					cause: { statusCode },
					environment: "production",
					kind: "createKeyCheckInconclusive",
					resourceKind: "place",
				},
			]);
		},
	);

	it("should warn without a cause when Roblox accepts the check", async ({ expect }) => {
		expect.assertions(1);

		const http = mockCreate(
			createFakeHttpClient().mockResponse({ body: { placeId: 1 }, status: 200 }),
		);
		const { events, progress } = recordingProgress();

		const result = await deploy({
			config: LOBBY,
			environment: "production",
			progress,
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: fakeStateStore().port,
		});
		assert(result.success, JSON.stringify(result));

		expect(inconclusiveChecks(events)).toStrictEqual([
			{
				environment: "production",
				kind: "createKeyCheckInconclusive",
				resourceKind: "place",
			},
		]);
	});
});
