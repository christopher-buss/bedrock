import {
	asRobloxAssetId,
	createPlaceDriver,
	createUniverseDriver,
	deploy,
	type DriverRegistry,
} from "@bedrock-rbx/core";
import { ApiError, type HttpClient, type HttpRequest } from "@bedrock-rbx/ocale";
import { AssetsClient } from "@bedrock-rbx/ocale/assets";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import {
	createFakeHttpClient,
	validPlaceBody,
	validUniverseBody,
} from "@bedrock-rbx/ocale/testing";
import { UniversesClient } from "@bedrock-rbx/ocale/universes";

import { assert, describe, it } from "vitest";

import type { Config } from "#src/core/schema";
import { importItemsAsync } from "#src/shell/import-items";
import { type FakeHttpClient, mockLiveIcon, UNUSED_DRIVER } from "#tests/helpers/asset-icon";
import { BADGE_TRAP } from "#tests/helpers/drivers";
import { environmentFrom } from "#tests/helpers/environment";
import { fakeStateStore } from "#tests/helpers/state-store";

const CONFIG_FILE = "bedrock.config.json";
const UNIVERSE_ICON = new Uint8Array([137, 80, 78, 71, 1]);
const ARENA_ICON = new Uint8Array([137, 80, 78, 71, 2]);

const CONFIG = {
	environments: {
		dev: {
			label: "dev",
			places: { arena: { placeId: "12" }, lobby: { placeId: "11" } },
			universe: { universeId: "123" },
		},
		production: {
			label: "prod",
			places: { arena: { placeId: "22" }, lobby: { placeId: "21" } },
			universe: { universeId: "456" },
		},
	},
	places: { arena: { serverSize: 10 }, lobby: { displayName: "Lobby" } },
	state: { backend: "gist", gistId: "abc" },
} satisfies Config;

const CLIENT = { credential: { apiKey: "fake", kind: "apiKey" as const }, sleep: async () => {} };

/** The fake clients of one Environment, and what Roblox holds there. */
interface LiveFixture {
	readonly assetsHttp: FakeHttpClient;
	readonly placesHttp: FakeHttpClient;
	readonly registry: DriverRegistry;
	readonly universesHttp: FakeHttpClient;
}

/**
 * Real place and universe Drivers on fake clients. Roblox holds a lobby
 * (the start place, whose icon is the experience icon) and an arena with
 * its own icon. The other Kinds throw on any call.
 *
 * @param live - Universe, place IDs, and the icon bytes the CDN serves.
 * @returns The Drivers and their clients, with the reads queued.
 */
function liveFixture(live: {
	readonly arenaIcon?: Uint8Array<ArrayBuffer>;
	readonly failArenaDownload?: true;
	readonly ids: readonly [lobby: string, arena: string];
	readonly only?: "placesOnly" | "universeOnly";
	readonly universeIcon?: Uint8Array<ArrayBuffer>;
	readonly universeId: string;
}): LiveFixture {
	const [lobby, arena] = live.ids;
	const placesHttp = createFakeHttpClient().mockResponse({
		body: {
			data: live.ids.map((id) => {
				return {
					id: Number(id),
					name: id,
					description: "",
					universeId: Number(live.universeId),
				};
			}),
		},
		status: 200,
	});
	for (const [id, displayName] of [
		[lobby, "[DEV] Lobby"],
		[arena, "[DEV] Arena"],
	] as const) {
		placesHttp.mockResponse({
			body: validPlaceBody({
				description: `The ${id}.`,
				displayName,
				path: `universes/${live.universeId}/places/${id}`,
				serverSize: 30,
			}),
			status: 200,
		});
	}

	const universesHttp = createFakeHttpClient().mockResponse({
		body: validUniverseBody({
			displayName: "[DEV] Arena Wars",
			path: `universes/${live.universeId}`,
			rootPlace: `universes/${live.universeId}/places/${lobby}`,
		}),
		status: 200,
	});
	const assetsHttp = createFakeHttpClient();
	const queued = {
		placesOnly: [
			["icon", "900"],
			["icon", "901"],
			["icon", "900"],
			["location", "901"],
		],
		universeOnly: [
			["icon", "900"],
			["location", "900"],
		],
	} as const;
	const both = [
		["icon", "900"],
		["icon", "901"],
		["icon", "900"],
		["location", "900"],
		["location", live.failArenaDownload === true ? "403" : "901"],
	] as const;
	const queue = live.only === undefined ? both : queued[live.only];
	for (const [answer, id] of queue) {
		if (answer === "icon") {
			mockLiveIcon(assetsHttp, id);
		} else if (id === "403") {
			assetsHttp.mockApiError({ statusCode: 403 });
		} else {
			assetsHttp.mockResponse({
				body: { location: `https://cdn.example.test/${id}` },
				status: 200,
			});
		}
	}

	const bytes: Readonly<Record<string, Uint8Array<ArrayBuffer>>> = {
		"https://cdn.example.test/900": live.universeIcon ?? UNIVERSE_ICON,
		"https://cdn.example.test/901": live.arenaIcon ?? ARENA_ICON,
	};
	const assets = new AssetsClient({
		...CLIENT,
		fetch: async (url) => new Response(bytes[url]),
		httpClient: assetsHttp,
	});
	const places = new PlacesClient({ ...CLIENT, httpClient: placesHttp });
	const universes = new UniversesClient({ ...CLIENT, httpClient: universesHttp });
	return {
		assetsHttp,
		placesHttp,
		registry: {
			badge: BADGE_TRAP,
			developerProduct: UNUSED_DRIVER,
			gamePass: UNUSED_DRIVER,
			place: createPlaceDriver({
				client: places,
				icon: { assets, universes },
				readFile: async () => new Uint8Array(),
				universeId: asRobloxAssetId(live.universeId),
			}),
			universe: createUniverseDriver({
				icon: { assets, readFile: async () => new Uint8Array() },
				places,
				universes,
			}),
		},
		universesHttp,
	};
}

/**
 * A Driver whose every read throws, so a list or read of its Kind fails the
 * test.
 */
const READ_TRAP = {
	...UNUSED_DRIVER,
	list: () => {
		throw new Error("Unexpected list");
	},
	read: () => {
		throw new Error("Unexpected read");
	},
};

/** Drivers whose every list or read throws. */
const READ_TRAP_REGISTRY: DriverRegistry = {
	badge: READ_TRAP,
	developerProduct: READ_TRAP,
	gamePass: READ_TRAP,
	place: READ_TRAP,
	universe: READ_TRAP,
};

function setUp(config: Config = CONFIG) {
	const files = new Map<string, string | Uint8Array>([
		[CONFIG_FILE, JSON.stringify(config, undefined, "\t")],
	]);
	return {
		files,
		options: {
			config,
			configFile: CONFIG_FILE,
			environment: "dev",
			fileExists: async (path: string) => files.has(path),
			getEnv: environmentFrom({}),
			readFile: async (path: string) => {
				const file = files.get(path);
				assert(file instanceof Uint8Array, `unexpected read of ${path}`);
				return file;
			},
			readTextFile: async (path: string) => String(files.get(path)),
			statePort: fakeStateStore().port,
			writeFile: async (path: string, contents: string | Uint8Array) => {
				files.set(path, contents);
			},
		},
	};
}

function configOf(files: ReadonlyMap<string, string | Uint8Array>): Config {
	const parsed = JSON.parse(String(files.get(CONFIG_FILE)));
	// eslint-disable-next-line ts/no-unsafe-type-assertion -- the import wrote this config from a Config.
	return parsed as unknown as Config;
}

describe("importItemsAsync untracked places", () => {
	it("should download an untracked place's icon to .bedrock/assets/places/<key>.png, and no icon for the start place", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const config = {
			...CONFIG,
			environments: {
				dev: { label: "dev", universe: { universeId: "123" } },
				production: { label: "prod", universe: { universeId: "456" } },
			},
			places: {},
		} satisfies Config;
		const { files, options } = setUp(config);
		const development = liveFixture({
			ids: ["11", "12"],
			only: "placesOnly",
			universeId: "123",
		});
		const production = liveFixture({
			ids: ["21", "22"],
			only: "placesOnly",
			universeId: "456",
		});
		const result = await importItemsAsync({
			...options,
			choose: async () => {
				return {
					data: {
						selections: [
							{
								kind: "place",
								links: { production: asRobloxAssetId("21") },
								robloxId: asRobloxAssetId("11"),
							},
							{
								kind: "place",
								links: { production: asRobloxAssetId("22") },
								robloxId: asRobloxAssetId("12"),
							},
						],
						untrack: [],
					},
					success: true,
				};
			},
			kinds: ["place"],
			linkRegistries: { production: production.registry },
			registry: development.registry,
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.refused).toBeEmpty();
		expect(result.data.iconsWritten).toStrictEqual([".bedrock/assets/places/arena.png"]);
		expect(files.get(".bedrock/assets/places/arena.png")).toStrictEqual(ARENA_ICON);
		expect(configOf(files)).toMatchObject({
			places: { arena: { icon: { "en-us": ".bedrock/assets/places/arena.png" } } },
		});
		expect(configOf(files)).not.toHaveProperty("places.lobby.icon");
	});

	it("should refuse an untracked place whose icon path already holds a file", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const config = {
			...CONFIG,
			environments: {
				dev: { label: "dev", universe: { universeId: "123" } },
				production: { label: "prod", universe: { universeId: "456" } },
			},
			places: {},
		} satisfies Config;
		const { files, options } = setUp(config);
		files.set(".bedrock/assets/places/arena.png", new Uint8Array([1]));
		const development = liveFixture({
			ids: ["11", "12"],
			only: "placesOnly",
			universeId: "123",
		});
		const production = liveFixture({
			ids: ["21", "22"],
			only: "placesOnly",
			universeId: "456",
		});
		const result = await importItemsAsync({
			...options,
			choose: async () => {
				return {
					data: {
						selections: [
							{
								kind: "place",
								links: { production: asRobloxAssetId("22") },
								robloxId: asRobloxAssetId("12"),
							},
						],
						untrack: [],
					},
					success: true,
				};
			},
			kinds: ["place"],
			linkRegistries: { production: production.registry },
			registry: development.registry,
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.refused).toMatchObject([{ reason: "iconFileExists", robloxId: "12" }]);
		expect(files.get(".bedrock/assets/places/arena.png")).toStrictEqual(new Uint8Array([1]));
	});
});

describe("importItemsAsync adopt", () => {
	it("should write universe.icon and the place icon with their files under .bedrock/assets, reading no other Kind", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const { files, options } = setUp();
		const live = liveFixture({ ids: ["11", "12"], universeId: "123" });
		const result = await importItemsAsync({
			...options,
			adopt: "all",
			kinds: ["universe", "place"],
			registry: {
				...live.registry,
				badge: READ_TRAP,
				developerProduct: READ_TRAP,
				gamePass: READ_TRAP,
			},
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.refused).toBeEmpty();
		expect(result.data.iconsWritten).toStrictEqual([
			".bedrock/assets/universe.png",
			".bedrock/assets/places/arena.png",
		]);
		expect([
			files.get(".bedrock/assets/universe.png"),
			files.get(".bedrock/assets/places/arena.png"),
		]).toStrictEqual([UNIVERSE_ICON, ARENA_ICON]);
		expect(configOf(files)).toMatchObject({
			places: {
				arena: {
					description: "The 12.",
					displayName: "Arena",
					icon: { "en-us": ".bedrock/assets/places/arena.png" },
					serverSize: 10,
				},
				lobby: { description: "The 11.", displayName: "Lobby", serverSize: 30 },
			},
			universe: {
				consoleEnabled: false,
				displayName: "Arena Wars",
				icon: { "en-us": ".bedrock/assets/universe.png" },
				visibility: "public",
			},
		});
		expect(configOf(files)).not.toHaveProperty("places.lobby.icon");
	});

	it("should adopt one declared place selected by id", async ({ expect }) => {
		expect.hasAssertions();

		const { files, options } = setUp();
		const live = liveFixture({ ids: ["11", "12"], only: "placesOnly", universeId: "123" });
		const result = await importItemsAsync({
			...options,
			kinds: ["place"],
			readFile: undefined,
			registry: live.registry,
			selections: [{ kind: "place", robloxId: asRobloxAssetId("12") }],
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.adopted.map(({ key }) => key)).toStrictEqual(["arena"]);
		expect(result.data.iconsWritten).toStrictEqual([".bedrock/assets/places/arena.png"]);
		expect(files.get(".bedrock/assets/places/arena.png")).toStrictEqual(ARENA_ICON);
		expect(configOf(files)).not.toHaveProperty("universe");
	});

	it("should never adopt the start place icon with --kind place", async ({ expect }) => {
		expect.hasAssertions();

		const { files, options } = setUp();
		const live = liveFixture({ ids: ["11", "12"], only: "placesOnly", universeId: "123" });
		const result = await importItemsAsync({
			...options,
			adopt: "all",
			kinds: ["place"],
			registry: live.registry,
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.adopted.map(({ key }) => key)).toStrictEqual(["arena", "lobby"]);
		expect(result.data.adopted[1]!.fields.at(-1)).toStrictEqual({
			field: "icon",
			status: "startPlaceIcon",
		});
		expect(result.data.iconsWritten).toStrictEqual([".bedrock/assets/places/arena.png"]);
		expect(configOf(files)).not.toHaveProperty("places.lobby.icon");
		expect(configOf(files)).not.toHaveProperty("universe");
	});

	it("should offer only the places in the picker with --kind place", async ({ expect }) => {
		expect.hasAssertions();

		const { options } = setUp();
		const live = liveFixture({ ids: ["11", "12"], only: "placesOnly", universeId: "123" });
		const offered: Array<string> = [];
		const result = await importItemsAsync({
			...options,
			choose: async (_items, ...[, adoptable]) => {
				offered.push(...adoptable.map(({ key }) => key));
				return { data: { selections: [], untrack: [] }, success: true };
			},
			kinds: ["place"],
			linkRegistries: {
				production: liveFixture({
					ids: ["21", "22"],
					only: "placesOnly",
					universeId: "456",
				}).registry,
			},
			registry: live.registry,
		});
		assert(result.success, JSON.stringify(result));

		expect(offered).toStrictEqual(["arena", "lobby"]);
	});

	it("should not read the universe in the picker when kinds leave out the universe and places", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const { options } = setUp();
		const noBadges = {
			...UNUSED_DRIVER,
			list: async () => ({ data: new Map<never, never>(), success: true as const }),
		};
		const registry = { ...READ_TRAP_REGISTRY, badge: noBadges };
		const result = await importItemsAsync({
			...options,
			choose: async () => ({ data: { selections: [], untrack: [] }, success: true }),
			kinds: ["badge"],
			linkRegistries: { production: registry },
			registry,
		});

		expect(result.success).toBe(true);
	});

	it("should never adopt the icon of a start place selected by id", async ({ expect }) => {
		expect.hasAssertions();

		const { files, options } = setUp();
		const live = liveFixture({ ids: ["11", "12"], only: "placesOnly", universeId: "123" });
		const result = await importItemsAsync({
			...options,
			kinds: ["place"],
			registry: live.registry,
			selections: [{ kind: "place", robloxId: asRobloxAssetId("11") }],
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.adopted.map(({ key }) => key)).toStrictEqual(["lobby"]);
		expect(result.data.adopted[0]!.fields.at(-1)).toStrictEqual({
			field: "icon",
			status: "startPlaceIcon",
		});
		expect(result.data.iconsWritten).toBeEmpty();
		expect(configOf(files)).not.toHaveProperty("places.lobby.icon");
	});

	it("should write an overlay icon only for an Environment whose live icon differs", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const { files, options } = setUp();
		const development = liveFixture({ ids: ["11", "12"], universeId: "123" });
		const first = await importItemsAsync({
			...options,
			adopt: "all",
			kinds: ["universe", "place"],
			registry: development.registry,
		});
		assert(first.success, JSON.stringify(first));

		const adopted = configOf(files);
		const production = liveFixture({
			arenaIcon: ARENA_ICON,
			ids: ["21", "22"],
			universeIcon: new Uint8Array([137, 80, 78, 71, 9]),
			universeId: "456",
		});
		const second = await importItemsAsync({
			...options,
			adopt: "all",
			config: adopted,
			environment: "production",
			kinds: ["universe", "place"],
			registry: production.registry,
		});
		assert(second.success, JSON.stringify(second));

		expect(second.data.iconsWritten).toStrictEqual([".bedrock/assets/production/universe.png"]);
		expect(configOf(files)).toMatchObject({
			environments: {
				production: {
					universe: { icon: { "en-us": ".bedrock/assets/production/universe.png" } },
				},
			},
		});
		expect(configOf(files)).not.toHaveProperty("environments.production.places.arena.icon");
		expect(configOf(files)).not.toHaveProperty("environments.dev.universe.icon");
		expect(second.data.adopted.find(({ key }) => key === "arena")!.fields.at(-1)).toStrictEqual(
			{
				field: "icon",
				status: "sameIcon",
			},
		);
	});

	it("should refuse a universe whose icon path already holds a file, and name the path", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const { files, options } = setUp();
		files.set(".bedrock/assets/universe.png", new Uint8Array([1]));
		const live = liveFixture({ ids: ["11", "12"], universeId: "123" });
		const result = await importItemsAsync({
			...options,
			adopt: "all",
			kinds: ["universe", "place"],
			registry: live.registry,
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.refused).toStrictEqual([
			{
				kind: "universe",
				message:
					"'universe': a file already exists at .bedrock/assets/universe.png. Move or delete it; bedrock import does not overwrite files.",
				reason: "iconFileExists",
				robloxId: "123",
			},
		]);
		expect(files.get(".bedrock/assets/universe.png")).toStrictEqual(new Uint8Array([1]));
		expect(configOf(files)).not.toHaveProperty("universe");
	});

	it("should skip an icon it cannot download", async ({ expect }) => {
		expect.hasAssertions();

		const { files, options } = setUp();
		const live = liveFixture({ failArenaDownload: true, ids: ["11", "12"], universeId: "123" });
		const result = await importItemsAsync({
			...options,
			adopt: "all",
			registry: live.registry,
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.adopted[1]!.fields.at(-1)).toStrictEqual({
			field: "icon",
			status: "notDownloaded",
		});
		expect(configOf(files)).not.toHaveProperty("places.arena.icon");
	});

	it("should warn about a redacted source Environment and adopt no icon from it", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const config = {
			...CONFIG,
			environments: {
				...CONFIG.environments,
				dev: { ...CONFIG.environments.dev, redacted: true },
			},
		} satisfies Config;
		const { files, options } = setUp(config);
		const live = liveFixture({ ids: ["11", "12"], universeId: "123" });
		const result = await importItemsAsync({
			...options,
			adopt: "all",
			registry: live.registry,
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.redacted).toStrictEqual(["universe", "place:arena", "place:lobby"]);
		expect(result.data.adopted.map(({ fields }) => fields.at(-1))).toStrictEqual([
			{ field: "icon", status: "placeholder" },
			{ field: "icon", status: "placeholder" },
			{ field: "icon", status: "startPlaceIcon" },
		]);
		expect(result.data.iconsWritten).toBeEmpty();
		expect(configOf(files)).not.toHaveProperty("universe.icon");
		expect(configOf(files)).not.toHaveProperty("places.arena.icon");
	});

	it("should adopt a universe selected by id, and write an overlay icon when the root's file cannot be read", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const { files, options } = setUp({
			...CONFIG,
			universe: { icon: { "en-us": "assets/missing.png" } },
		});
		const live = liveFixture({ ids: ["11", "12"], only: "universeOnly", universeId: "123" });
		const result = await importItemsAsync({
			...options,
			adopt: [{ kind: "universe", robloxId: asRobloxAssetId("123") }],
			kinds: ["universe"],
			registry: live.registry,
		});
		assert(result.success, JSON.stringify(result));

		expect(result.data.iconsWritten).toStrictEqual([".bedrock/assets/dev/universe.png"]);
		expect(configOf(files)).toMatchObject({
			environments: {
				dev: { universe: { icon: { "en-us": ".bedrock/assets/dev/universe.png" } } },
			},
		});
		expect(live.placesHttp.requests).toBeEmpty();
	});
});

/**
 * A fake transport that answers each request from Roblox's state by URL,
 * so a deploy's reads need no fixed order, and records every request.
 *
 * @param route - The body of the answer to a request, or `undefined` for a
 *   404.
 * @returns The client and the `METHOD url` line of each request.
 */
function routedClient(route: (request: HttpRequest) => unknown): {
	readonly client: HttpClient;
	readonly lines: Array<string>;
} {
	const lines: Array<string> = [];
	return {
		client: {
			request: async (request) => {
				lines.push(`${request.method} ${request.url}`);
				const body = route(request);
				return body === undefined
					? {
							err: new ApiError("Not found", { statusCode: 404 }),
							success: false,
						}
					: { data: { body, headers: {}, status: 200 }, success: true };
			},
		},
		lines,
	};
}

const ICON_OF: Readonly<Record<string, string>> = { "11": "900", "12": "901" };

function robloxAnswer(request: HttpRequest): unknown {
	const { pathname, search } = new URL(request.url, "https://apis.roblox.com");
	const url = pathname + search;
	const place = /^\/cloud\/v2\/universes\/123\/places\/(\d+)$/.exec(pathname);
	if (place !== null) {
		return validPlaceBody({
			description: `The ${String(place[1])}.`,
			displayName: place[1] === "11" ? "[DEV] Lobby" : "[DEV] Arena",
			path: `universes/123/places/${String(place[1])}`,
			serverSize: 30,
		});
	}

	if (url.startsWith("/cloud/v2/universes/123")) {
		return validUniverseBody({
			displayName: "[DEV] Arena Wars",
			path: "universes/123",
			rootPlace: "universes/123/places/11",
		});
	}

	const icon = /^\/assets\/v1\/assets\/(\d+)\?readMask=icon$/.exec(url);
	if (icon !== null) {
		return { icon: `assets/${String(ICON_OF[String(icon[1])])}` };
	}

	if (url.endsWith("/activate")) {
		return {};
	}

	const delivery = /^\/asset-delivery-api\/v1\/assetId\/(\d+)$/.exec(url);
	return delivery === null
		? undefined
		: { location: `https://cdn.example.test/${String(delivery[1])}` };
}

describe("deploy after adopt", () => {
	it("should upload no image and publish no place for the adopted icons", async ({ expect }) => {
		expect.hasAssertions();

		const { files, options } = setUp();
		const imported = await importItemsAsync({
			...options,
			adopt: "all",
			kinds: ["universe", "place"],
			registry: liveFixture({ ids: ["11", "12"], universeId: "123" }).registry,
		});
		assert(imported.success, JSON.stringify(imported));

		const roblox = routedClient(robloxAnswer);
		const bytes: Readonly<Record<string, Uint8Array<ArrayBuffer>>> = {
			"https://cdn.example.test/900": UNIVERSE_ICON,
			"https://cdn.example.test/901": ARENA_ICON,
		};
		const clients = { ...CLIENT, httpClient: roblox.client };
		const assets = new AssetsClient({
			...clients,
			fetch: async (url) => new Response(bytes[url]),
		});
		const places = new PlacesClient(clients);
		const universes = new UniversesClient(clients);
		const deployed = await deploy({
			config: configOf(files),
			environment: "dev",
			getEnv: environmentFrom({}),
			readFile: options.readFile,
			registry: {
				badge: BADGE_TRAP,
				developerProduct: UNUSED_DRIVER,
				gamePass: UNUSED_DRIVER,
				place: createPlaceDriver({
					client: places,
					icon: { assets, universes },
					readFile: options.readFile,
					universeId: asRobloxAssetId("123"),
				}),
				universe: createUniverseDriver({
					icon: { assets, readFile: options.readFile },
					places,
					universes,
				}),
			},
			statePort: fakeStateStore().port,
		});
		assert(deployed.success, JSON.stringify(deployed));

		expect(roblox.lines).toIncludeAllMembers([
			"GET /asset-delivery-api/v1/assetId/900",
			"GET /asset-delivery-api/v1/assetId/901",
		]);
		expect(
			roblox.lines.filter((line) => /^(?:PATCH|POST) \/assets|versions/.test(line)),
		).toBeEmpty();
	});
});
