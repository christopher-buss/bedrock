import {
	asResourceKey,
	asRobloxAssetId,
	buildDesired,
	createPlaceDriver,
	deploy,
	diff,
	type DriverRegistry,
	flattenConfig,
	selectEnvironment,
} from "@bedrock-rbx/core";
import { AssetsClient } from "@bedrock-rbx/ocale/assets";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import {
	createFakeHttpClient,
	type FakeHttpClient,
	validPlaceBody,
} from "@bedrock-rbx/ocale/testing";
import { UniversesClient } from "@bedrock-rbx/ocale/universes";

import { assert, describe, it, vi } from "vitest";

import { none } from "#src/core/none";
import type { Config } from "#src/core/schema";
import type { BedrockState } from "#src/core/state";
import { mockIconUpdate, requestLines } from "#tests/helpers/asset-icon";
import { placeCurrent } from "#tests/helpers/resources";
import { fakeStateStore } from "#tests/helpers/state-store";

const UNIVERSE_ID = "123";
const NEW_PLACE_ID = "777";
const RBXL_BYTES = new Uint8Array([
	0x3c, 0x72, 0x6f, 0x62, 0x6c, 0x6f, 0x78, 0x21, 0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const CREATE_URL = `POST /universes/v1/user/universes/${UNIVERSE_ID}/places`;
const PUBLISH_URL = `POST /universes/v1/${UNIVERSE_ID}/places/${NEW_PLACE_ID}/versions?versionType=Published`;
const PATCH_URL = `PATCH /cloud/v2/universes/${UNIVERSE_ID}/places/${NEW_PLACE_ID}?updateMask=displayName,description,serverSize`;
const SENT_AT = "2026-12-12T10:00:00.000Z";
const MARKER = {
	key: asResourceKey("lobby"),
	name: "lobby",
	kind: "place",
	sentAt: SENT_AT,
} as const;

const trap = {
	create() {
		throw new Error("Unexpected create");
	},
	retire() {
		throw new Error("Unexpected retire");
	},
};

function registryFor(http: FakeHttpClient, assetsHttp = createFakeHttpClient()): DriverRegistry {
	const options = {
		credential: { apiKey: "fake", kind: "apiKey" as const },
		sleep: async () => {},
	};
	return {
		badge: trap,
		developerProduct: trap,
		gamePass: trap,
		place: createPlaceDriver({
			client: new PlacesClient({ ...options, httpClient: http }),
			icon: {
				assets: new AssetsClient({ ...options, httpClient: assetsHttp }),
				universes: new UniversesClient({ ...options, httpClient: http }),
			},
			readFile: async () => RBXL_BYTES,
			universeId: asRobloxAssetId(UNIVERSE_ID),
		}),
		universe: trap,
	};
}

function keyCheckPassing(): FakeHttpClient {
	return createFakeHttpClient().mockApiError({ statusCode: 400 });
}

function lobbyConfig(lobby: Record<string, unknown> = {}): Config {
	return {
		environments: { production: {} },
		places: {
			lobby: { description: "The lobby.", displayName: "Lobby", serverSize: 20, ...lobby },
		},
	};
}

describe("provisioning a config-only place", () => {
	it("should plan a create for a place entry with no placeId and no tracked State entry", async ({
		expect,
	}) => {
		expect.assertions(2);

		const resolved = selectEnvironment(lobbyConfig(), "production");
		assert(resolved.success);
		const desired = await buildDesired({
			readFile: async () => new Uint8Array(),
			resources: flattenConfig(resolved.data),
		});
		assert(desired.success);

		const ops = diff(desired.data, []);

		expect(ops.map((op) => op.type)).toStrictEqual(["create"]);
		expect(ops[0]).not.toHaveProperty("desired.placeId");
	});

	it("should create the place from Baseplate, apply its metadata, and record its placeId in Outputs", async ({
		expect,
	}) => {
		expect.assertions(4);

		const http = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const store = fakeStateStore();

		const result = await deploy({
			config: lobbyConfig(),
			environment: "production",
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: store.port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestLines(http)).toStrictEqual([
			CREATE_URL,
			CREATE_URL,
			`PATCH /cloud/v2/universes/${UNIVERSE_ID}/places/${NEW_PLACE_ID}?updateMask=displayName,description,serverSize`,
		]);
		expect(http.requests[1]!.request.body).toStrictEqual({ templatePlaceId: 95206881 });
		expect(http.requests[2]!.request.body).toStrictEqual({
			description: "The lobby.",
			displayName: "Lobby",
			serverSize: 20,
		});
		expect(store.states.get("production")!.resources).toStrictEqual([
			expect.objectContaining({
				key: "lobby",
				kind: "place",
				outputs: { placeId: NEW_PLACE_ID, versionNumber: undefined },
			}),
		]);
	});

	it.for([
		["the root entry", lobbyConfig({ templatePlaceId: "4711" })],
		[
			"the Environment overlay over the root entry",
			{
				...lobbyConfig({ templatePlaceId: "1" }),
				environments: { production: { places: { lobby: { templatePlaceId: "4711" } } } },
			},
		],
	] as const)("should copy the templatePlaceId of %s", async ([, config], { expect }) => {
		expect.assertions(1);

		const http = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });

		const result = await deploy({
			config,
			environment: "production",
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: fakeStateStore().port,
		});
		assert(result.success, JSON.stringify(result));

		expect(http.requests[1]!.request.body).toStrictEqual({ templatePlaceId: 4711 });
	});

	it("should remove the copied icon from the new place in the same run when the entry declares none", async ({
		expect,
	}) => {
		expect.assertions(1);

		const http = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const assetsHttp = mockIconUpdate(createFakeHttpClient(), NEW_PLACE_ID);

		const result = await deploy({
			config: lobbyConfig({ icon: none }),
			environment: "production",
			readFile: async () => new Uint8Array(),
			registry: registryFor(http, assetsHttp),
			statePort: fakeStateStore().port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestLines(assetsHttp)[0]).toBe(
			`PATCH /assets/v1/assets/${NEW_PLACE_ID}?updateMask=icon`,
		);
	});

	it("should update the same place on the next deploy instead of creating another", async ({
		expect,
	}) => {
		expect.assertions(2);

		const http = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 })
			.mockResponse({ body: validPlaceBody({ displayName: "Lobby 2" }), status: 200 });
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

		const first = await deployWith(lobbyConfig());
		assert(first.success, JSON.stringify(first));
		const second = await deployWith(lobbyConfig({ displayName: "Lobby 2" }));
		assert(second.success, JSON.stringify(second));

		expect(requestLines(http).slice(3)).toStrictEqual([
			`PATCH /cloud/v2/universes/${UNIVERSE_ID}/places/${NEW_PLACE_ID}?updateMask=displayName`,
		]);
		expect(http.pendingMocks).toBe(0);
	});

	it("should write the new placeId to State right after the create, before the metadata update", async ({
		expect,
	}) => {
		expect.assertions(2);

		const http = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const store = fakeStateStore();
		const firstWrite: Array<{ readonly requests: number; readonly state: BedrockState }> = [];

		const result = await deploy({
			config: lobbyConfig(),
			environment: "production",
			live: false,
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: {
				...store.port,
				write: async (state, expected) => {
					firstWrite.push({ requests: http.requests.length, state });
					return store.port.write(state, expected);
				},
			},
		});
		assert(result.success, JSON.stringify(result));

		// The key check, then the create: the metadata update has not been sent.
		expect(firstWrite[0]!.requests).toBe(2);
		expect(firstWrite[0]!.state.resources).toStrictEqual([
			expect.objectContaining({
				key: "lobby",
				displayName: undefined,
				kind: "place",
				outputs: { placeId: NEW_PLACE_ID, versionNumber: undefined },
			}),
		]);
	});

	it("should keep the new placeId in State when a later step fails, and plan no create on the next deploy", async ({
		expect,
	}) => {
		expect.assertions(3);

		const store = fakeStateStore();
		const failing = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockApiError({ statusCode: 400 });
		const first = await deploy({
			config: lobbyConfig(),
			environment: "production",
			live: false,
			readFile: async () => new Uint8Array(),
			registry: registryFor(failing),
			statePort: store.port,
		});

		expect(first.success).toBeFalse();
		expect(store.states.get("production")!.resources).toStrictEqual([
			expect.objectContaining({
				key: "lobby",
				outputs: { placeId: NEW_PLACE_ID, versionNumber: undefined },
			}),
		]);

		const http = createFakeHttpClient().mockResponse({ body: validPlaceBody(), status: 200 });
		const second = await deploy({
			config: lobbyConfig(),
			environment: "production",
			live: false,
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: store.port,
		});
		assert(second.success, JSON.stringify(second));

		expect(requestLines(http)).toStrictEqual([
			`PATCH /cloud/v2/universes/${UNIVERSE_ID}/places/${NEW_PLACE_ID}?updateMask=displayName,description,serverSize`,
		]);
	});

	it("should keep the new placeId in State after an Interrupt that comes once the place exists", async ({
		expect,
	}) => {
		expect.assertions(2);

		const http = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const store = fakeStateStore();
		const interrupt = new AbortController();

		await deploy({
			config: lobbyConfig(),
			environment: "production",
			interruptGraceEnd: interrupt.signal,
			live: false,
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			signal: interrupt.signal,
			statePort: {
				...store.port,
				write: async (state, expected) => {
					interrupt.abort();
					return store.port.write(state, expected);
				},
			},
		});

		expect(store.writes.length).toBeGreaterThan(0);
		expect(store.states.get("production")!.resources).toStrictEqual([
			expect.objectContaining({
				key: "lobby",
				outputs: { placeId: NEW_PLACE_ID, versionNumber: undefined },
			}),
		]);
	});

	it("should never plan a create for a Key that State tracks, whatever its config says", async ({
		expect,
	}) => {
		expect.assertions(2);

		const tracked = placeCurrent({
			key: asResourceKey("lobby"),
			description: "The lobby.",
			displayName: "Lobby",
			fileHash: undefined,
			filePath: undefined,
			serverSize: 20,
		});
		const store = fakeStateStore({
			initial: {
				production: { environment: "production", resources: [tracked], version: 1 },
			},
		});
		const resolved = selectEnvironment(lobbyConfig(), "production");
		assert(resolved.success);
		const desired = await buildDesired({
			readFile: async () => new Uint8Array(),
			resources: flattenConfig(resolved.data),
		});
		assert(desired.success);

		expect(diff(desired.data, [tracked]).map((op) => op.type)).not.toContain("create");

		const http = createFakeHttpClient();
		const result = await deploy({
			config: lobbyConfig(),
			environment: "production",
			live: false,
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: store.port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestLines(http)).toStrictEqual([]);
	});

	it("should keep managing the same place, its ID now in Outputs, when a deployed entry drops its placeId", async ({
		expect,
	}) => {
		expect.assertions(2);

		const adopted = placeCurrent({
			key: asResourceKey("lobby"),
			description: "The lobby.",
			displayName: "Lobby",
			fileHash: undefined,
			filePath: undefined,
			placeId: asRobloxAssetId("11"),
			serverSize: 20,
		});
		const store = fakeStateStore({
			initial: {
				production: { environment: "production", resources: [adopted], version: 1 },
			},
		});
		const http = createFakeHttpClient();

		const result = await deploy({
			config: lobbyConfig(),
			environment: "production",
			live: false,
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: store.port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestLines(http)).toStrictEqual([]);
		expect(store.states.get("production")!.resources).toStrictEqual([
			{
				key: "lobby",
				description: "The lobby.",
				displayName: "Lobby",
				fileHash: undefined,
				filePath: undefined,
				kind: "place",
				outputs: { placeId: "11", versionNumber: 1 },
				serverSize: 20,
			},
		]);
	});

	it("should not publish the place file again when a deployed entry drops its placeId", async ({
		expect,
	}) => {
		expect.assertions(2);

		const adopted = placeCurrent({
			key: asResourceKey("lobby"),
			description: "The lobby.",
			displayName: "Lobby",
			placeId: asRobloxAssetId("11"),
			serverSize: 20,
		});
		const store = fakeStateStore({
			initial: {
				production: { environment: "production", resources: [adopted], version: 1 },
			},
		});
		const http = createFakeHttpClient();

		const result = await deploy({
			config: lobbyConfig({ filePath: adopted.filePath }),
			environment: "production",
			live: false,
			readFile: async () => new Uint8Array([1, 2, 3]),
			registry: registryFor(http),
			statePort: store.port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestLines(http)).toStrictEqual([]);
		expect(store.states.get("production")!.resources).toStrictEqual([
			expect.objectContaining({ outputs: { placeId: "11", versionNumber: 1 } }),
		]);
	});

	describe("when a provisioned entry gains a placeId", () => {
		const provisionedPlace = placeCurrent({
			key: asResourceKey("lobby"),
			description: "The lobby.",
			displayName: "Lobby",
			fileHash: undefined,
			filePath: undefined,
			outputs: { placeId: asRobloxAssetId(NEW_PLACE_ID), versionNumber: undefined },
			serverSize: 20,
		});
		const { placeId: _adopted, ...provisioned } = provisionedPlace;

		function namingPlaceId(placeId: string): Config {
			return {
				...lobbyConfig(),
				environments: { production: { places: { lobby: { placeId } } } },
			};
		}

		async function deployWithAsync(config: Config, http: FakeHttpClient) {
			return deploy({
				config,
				environment: "production",
				live: false,
				readFile: async () => new Uint8Array(),
				registry: registryFor(http),
				statePort: fakeStateStore({
					initial: {
						production: {
							environment: "production",
							resources: [provisioned],
							version: 1,
						},
					},
				}).port,
			});
		}

		it("should do nothing when the placeId is the one State tracks", async ({ expect }) => {
			expect.assertions(1);

			const http = createFakeHttpClient();

			const result = await deployWithAsync(namingPlaceId(NEW_PLACE_ID), http);
			assert(result.success, JSON.stringify(result));

			expect(requestLines(http)).toStrictEqual([]);
		});

		it("should fail naming Import and Key rename when the placeId differs", async ({
			expect,
		}) => {
			expect.assertions(2);

			const http = createFakeHttpClient();

			const result = await deployWithAsync(namingPlaceId("999"), http);

			expect(result).toMatchObject({
				err: {
					cause: {
						kind: "renameRejected",
						message: expect.stringMatching(/import place 999.*rename/iu) as unknown,
					},
					kind: "buildDesiredFailed",
				},
				success: false,
			});
			expect(requestLines(http)).toStrictEqual([]);
		});
	});

	describe("when a create ends without a known result", () => {
		it.for([
			["a server error", (http: FakeHttpClient) => http.mockApiError({ statusCode: 503 })],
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
			[
				"a time limit that ran out",
				(http: FakeHttpClient) => {
					return http.mockNetworkError({
						cause: new DOMException("The operation timed out.", "TimeoutError"),
					});
				},
			],
		] as const)(
			"should stop after %s, retry nothing, name Import, and mark the Key in State",
			async ([, answer], { expect, onTestFinished }) => {
				expect.assertions(3);

				vi.useFakeTimers({ now: new Date(SENT_AT), toFake: ["Date"] });
				onTestFinished(() => {
					vi.useRealTimers();
				});
				const http = answer(keyCheckPassing());
				const store = fakeStateStore();

				const result = await deploy({
					config: lobbyConfig(),
					environment: "production",
					live: false,
					readFile: async () => new Uint8Array(),
					registry: registryFor(http),
					statePort: store.port,
				});

				expect(requestLines(http)).toStrictEqual([CREATE_URL, CREATE_URL]);
				expect(result).toMatchObject({
					err: {
						cause: {
							failures: [
								{
									key: "lobby",
									cause: {
										message: expect.stringMatching(/import it/iu) as unknown,
									},
								},
							],
						},
						kind: "applyFailed",
					},
				});
				expect(store.states.get("production")!.unconfirmedPaidCreates).toStrictEqual([
					MARKER,
				]);
			},
		);

		it("should refuse the next deploy before any request while the Key stays marked", async ({
			expect,
		}) => {
			expect.assertions(2);

			const http = createFakeHttpClient();
			const result = await deploy({
				config: lobbyConfig(),
				environment: "production",
				readFile: async () => new Uint8Array(),
				registry: registryFor(http),
				statePort: fakeStateStore({
					initial: {
						production: {
							environment: "production",
							resources: [],
							unconfirmedPaidCreates: [MARKER],
							version: 1,
						},
					},
				}).port,
			});

			expect(result).toStrictEqual({
				err: { creates: [MARKER], kind: "unconfirmedPaidCreates" },
				success: false,
			});
			expect(requestLines(http)).toStrictEqual([]);
		});

		function markedStore() {
			return fakeStateStore({
				initial: {
					production: {
						environment: "production",
						resources: [],
						unconfirmedPaidCreates: [MARKER],
						version: 1,
					},
				},
			});
		}

		it("should clear the marker on the next deploy once config gives the place a new Key", async ({
			expect,
		}) => {
			expect.assertions(2);

			const http = keyCheckPassing()
				.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
				.mockResponse({ body: validPlaceBody(), status: 200 });
			const store = markedStore();
			const config = lobbyConfig();

			const result = await deploy({
				config: { ...config, places: { hub: config.places!["lobby"]! } },
				environment: "production",
				live: false,
				readFile: async () => new Uint8Array(),
				registry: registryFor(http),
				statePort: store.port,
			});
			assert(result.success, JSON.stringify(result));

			expect(store.states.get("production")).not.toHaveProperty("unconfirmedPaidCreates");
			expect(store.states.get("production")!.resources).toStrictEqual([
				expect.objectContaining({ key: "hub" }),
			]);
		});

		it("should clear the marker on the next deploy once config drops the place", async ({
			expect,
		}) => {
			expect.assertions(2);

			const http = keyCheckPassing()
				.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
				.mockResponse({ body: validPlaceBody(), status: 200 });
			const store = markedStore();

			const result = await deploy({
				config: { environments: { production: {} }, places: { arena: { serverSize: 10 } } },
				environment: "production",
				live: false,
				readFile: async () => new Uint8Array(),
				registry: registryFor(http),
				statePort: store.port,
			});
			assert(result.success, JSON.stringify(result));

			expect(store.states.get("production")).not.toHaveProperty("unconfirmedPaidCreates");
			expect(store.states.get("production")!.resources).toStrictEqual([
				expect.objectContaining({ key: "arena" }),
			]);
		});
	});

	it("should stop without touching the place when Roblox refuses the create", async ({
		expect,
	}) => {
		expect.assertions(3);

		const http = keyCheckPassing().mockApiError({ statusCode: 403 });
		const store = fakeStateStore();

		const result = await deploy({
			config: lobbyConfig(),
			environment: "production",
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: store.port,
		});

		expect(result.success).toBeFalse();
		expect(requestLines(http)).toStrictEqual([CREATE_URL, CREATE_URL]);
		expect(store.states.get("production")).not.toHaveProperty("unconfirmedPaidCreates");
	});
});

describe("provisioning a place with a filePath", () => {
	function buildableConfig(): Config {
		return lobbyConfig({ filePath: "lobby.rbxl" });
	}

	it("should create the place, apply its metadata, then publish its file over the template in one deploy", async ({
		expect,
	}) => {
		expect.assertions(2);

		const http = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 })
			.mockResponse({ body: { versionNumber: 1 }, status: 200 });
		const store = fakeStateStore();

		const result = await deploy({
			config: buildableConfig(),
			environment: "production",
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: store.port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestLines(http)).toStrictEqual([CREATE_URL, CREATE_URL, PATCH_URL, PUBLISH_URL]);
		expect(store.states.get("production")!.resources).toStrictEqual([
			expect.objectContaining({
				key: "lobby",
				filePath: "lobby.rbxl",
				outputs: { placeId: NEW_PLACE_ID, versionNumber: 1 },
			}),
		]);
	});

	it("should keep the placeId in State when the publish fails, and publish without a second create on the next deploy", async ({
		expect,
	}) => {
		expect.assertions(4);

		const http = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 })
			.mockApiError({ statusCode: 400 })
			.mockResponse({ body: { versionNumber: 1 }, status: 200 });
		const store = fakeStateStore();
		async function deployOnce() {
			return deploy({
				config: buildableConfig(),
				environment: "production",
				live: false,
				readFile: async () => new Uint8Array(),
				registry: registryFor(http),
				statePort: store.port,
			});
		}

		const first = await deployOnce();

		expect(first.success).toBeFalse();
		expect(store.states.get("production")!.resources).toStrictEqual([
			expect.objectContaining({
				key: "lobby",
				outputs: { placeId: NEW_PLACE_ID, versionNumber: undefined },
			}),
		]);

		const second = await deployOnce();
		assert(second.success, JSON.stringify(second));

		expect(requestLines(http).slice(4)).toStrictEqual([PUBLISH_URL]);
		expect(store.states.get("production")!.resources).toStrictEqual([
			expect.objectContaining({ outputs: { placeId: NEW_PLACE_ID, versionNumber: 1 } }),
		]);
	});

	it("should create the place before the build step, so the codegen emitter sees its placeId", async ({
		expect,
	}) => {
		expect.assertions(4);

		const http = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 })
			.mockResponse({ body: { versionNumber: 1 }, status: 200 });
		const store = fakeStateStore();
		const requestsAtBuild: Array<number> = [];
		const emitted: Array<unknown> = [];

		const result = await deploy({
			build: () => {
				requestsAtBuild.push(http.requests.length);
			},
			codegenWriter: {
				async write() {
					return { data: undefined, success: true };
				},
			},
			config: { ...buildableConfig(), codegen: { enabled: true } },
			emit: ({ environments }) => {
				emitted.push(environments["production"]!.resources[0]!.outputs);
				return [];
			},
			environment: "production",
			readFile: async () => new Uint8Array(),
			registry: registryFor(http),
			statePort: store.port,
		});
		assert(result.success, JSON.stringify(result));

		expect(requestsAtBuild).toStrictEqual([3]);
		expect(emitted).toStrictEqual([{ placeId: NEW_PLACE_ID, versionNumber: undefined }]);
		expect(requestLines(http)).toStrictEqual([CREATE_URL, CREATE_URL, PATCH_URL, PUBLISH_URL]);
		expect(store.states.get("production")!.resources).toStrictEqual([
			expect.objectContaining({
				filePath: "lobby.rbxl",
				outputs: { placeId: NEW_PLACE_ID, versionNumber: 1 },
			}),
		]);
	});

	it("should publish on the next codegen deploy without a second create when the publish fails", async ({
		expect,
	}) => {
		expect.assertions(2);

		const http = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 })
			.mockApiError({ statusCode: 400 })
			.mockResponse({ body: { versionNumber: 1 }, status: 200 });
		const store = fakeStateStore();
		async function deployOnce() {
			return deploy({
				build: () => {},
				codegenWriter: {
					async write() {
						return { data: undefined, success: true };
					},
				},
				config: { ...buildableConfig(), codegen: { enabled: true } },
				emit: () => [],
				environment: "production",
				live: false,
				readFile: async () => new Uint8Array(),
				registry: registryFor(http),
				statePort: store.port,
			});
		}

		const first = await deployOnce();

		expect(first.success).toBeFalse();

		const second = await deployOnce();
		assert(second.success, JSON.stringify(second));

		expect(requestLines(http).slice(4)).toStrictEqual([PUBLISH_URL]);
	});
});

describe("renaming the Key of a provisioned place with a filePath", () => {
	it("should rebind the place on a codegen deploy without a create or a second publish", async ({
		expect,
	}) => {
		expect.assertions(2);

		const http = keyCheckPassing()
			.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 })
			.mockResponse({ body: { versionNumber: 1 }, status: 200 });
		const store = fakeStateStore();
		const lobby = {
			description: "The lobby.",
			displayName: "Lobby",
			filePath: "lobby.rbxl",
			serverSize: 20,
		};
		async function deployOnce(places: NonNullable<Config["places"]>) {
			return deploy({
				build: () => {},
				codegenWriter: {
					async write() {
						return { data: undefined, success: true };
					},
				},
				config: { codegen: { enabled: true }, environments: { production: {} }, places },
				emit: () => [],
				environment: "production",
				live: false,
				readFile: async () => new Uint8Array(),
				registry: registryFor(http),
				statePort: store.port,
			});
		}

		const first = await deployOnce({ lobby });
		assert(first.success, JSON.stringify(first));

		const renamed = await deployOnce({ hub: { ...lobby, movedFrom: "lobby" } });
		assert(renamed.success, JSON.stringify(renamed));

		expect(requestLines(http)).toStrictEqual([CREATE_URL, CREATE_URL, PATCH_URL, PUBLISH_URL]);
		expect(store.states.get("production")!.resources).toStrictEqual([
			expect.objectContaining({
				key: "hub",
				filePath: "lobby.rbxl",
				outputs: { placeId: NEW_PLACE_ID, versionNumber: 1 },
			}),
		]);
	});
});
