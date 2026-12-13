import {
	asResourceKey,
	asRobloxAssetId,
	type BedrockState,
	buildDesired,
	createClackProgressAdapter,
	createDeveloperProductDriver,
	createGamePassDriver,
	createPlaceDriver,
	createUniverseDriver,
	deploy,
	diff,
	type DriverRegistry,
	type ProgressEvent,
	provision,
	publish,
	type ResourceCurrentState,
} from "@bedrock-rbx/core";
import { AssetsClient } from "@bedrock-rbx/ocale/assets";
import { DeveloperProductsClient } from "@bedrock-rbx/ocale/developer-products";
import { GamePassesClient } from "@bedrock-rbx/ocale/game-passes";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import {
	createFakeHttpClient,
	type FakeHttpClient,
	validDeveloperProductBody,
	validPlaceBody,
} from "@bedrock-rbx/ocale/testing";
import { UniversesClient } from "@bedrock-rbx/ocale/universes";
import { fromAny } from "@total-typescript/shoehorn";

import { assert, describe, it, vi } from "vitest";

import { previewDiffAsync } from "#src/shell/preview-diff";
import { formRequestPartAsync, mockIconUpdate, requestLines } from "#tests/helpers/asset-icon";
import { fakeClackPort } from "#tests/helpers/clack";
import { BADGE_TRAP } from "#tests/helpers/drivers";
import {
	gamePassCurrent,
	gamePassDesired,
	placeCurrent,
	placeDesired,
	universeCurrent,
	universeDesired,
} from "#tests/helpers/resources";
import { fakeStateStore } from "#tests/helpers/state-store";

const CURRENT = placeCurrent({
	description: "Play here",
	displayName: "Old arena",
	serverSize: 30,
});
const CONFIG = {
	environments: { production: {} },
	places: { "start-place": { retired: true } },
} as const;

async function noFilesAsync(): Promise<Uint8Array> {
	throw new Error("Retirement must not read artifacts");
}

function registry(httpClient: FakeHttpClient, assetsHttp?: FakeHttpClient): DriverRegistry {
	const options = {
		credential: { apiKey: "fake", kind: "apiKey" } as const,
		httpClient,
		sleep: async () => {},
	};
	const dependencies = { readFile: noFilesAsync, universeId: asRobloxAssetId("123") };
	const icon =
		assetsHttp === undefined
			? {}
			: {
					icon: {
						assets: new AssetsClient({ ...options, httpClient: assetsHttp }),
						universes: new UniversesClient(options),
					},
				};
	return {
		badge: BADGE_TRAP,
		developerProduct: createDeveloperProductDriver({
			...dependencies,
			client: new DeveloperProductsClient(options),
		}),
		gamePass: createGamePassDriver({ ...dependencies, client: new GamePassesClient(options) }),
		place: createPlaceDriver({
			...dependencies,
			client: new PlacesClient(options),
			...icon,
		}),
		universe: createUniverseDriver({
			places: new PlacesClient(options),
			universes: new UniversesClient(options),
		}),
	};
}

const { placeId: _adoptedId, ...PROVISIONED_FIELDS } = placeCurrent({
	description: "Play here",
	displayName: "Old arena",
	serverSize: 30,
});
const PROVISIONED: ResourceCurrentState<"place"> = {
	...PROVISIONED_FIELDS,
	outputs: { placeId: asRobloxAssetId("4711"), versionNumber: 1 },
};

function provisionedState(): BedrockState {
	return { environment: "production", resources: [PROVISIONED], version: 1 };
}

function placeRequests(http: FakeHttpClient): ReadonlyArray<unknown> {
	return http.requests.map(({ request }) => [request.method, request.url, request.body]);
}

const RETIRED_PROVISIONED_PATCH = [
	"PATCH",
	"/cloud/v2/universes/123/places/4711?updateMask=description,displayName,serverSize",
	{ description: "", displayName: "[Retired] start-place", serverSize: 1 },
];

function initialState(): BedrockState {
	return {
		environment: "production",
		pendingRebuild: new Set([CURRENT.key]),
		realDisplay: {
			"place:start-place": { description: "Real description", displayName: "Real arena" },
		},
		resources: [CURRENT],
		version: 1,
	};
}

const FAILURES = [
	{
		arrange: (http: FakeHttpClient) => {
			return http.mockApiError({ message: "Retire rejected", statusCode: 403 });
		},
		failure: "read",
		methods: ["GET"],
	},
	{
		arrange: (http: FakeHttpClient) => {
			return http
				.mockResponse({ body: validPlaceBody({ root: false }), status: 200 })
				.mockApiError({ message: "Retire rejected", statusCode: 409 });
		},
		failure: "patch",
		methods: ["GET", "PATCH"],
	},
	{
		arrange: (http: FakeHttpClient) => http.mockResponse({ body: { root: true }, status: 200 }),
		failure: "malformed",
		methods: ["GET"],
	},
];

describe("place retirement", () => {
	it.for([true, "untrack"] as const)(
		"should validate every marker before any stage filter when a later untyped universe requests %s",
		async (retired, { expect }) => {
			expect.assertions(1);

			const resources: Parameters<typeof buildDesired>[0]["resources"] = fromAny([
				{ key: asResourceKey("old-pass"), kind: "gamePass", retired: true },
				{ key: universeCurrent().key, kind: "universe", retired },
			]);

			await expect(
				buildDesired({ include: () => false, readFile: noFilesAsync, resources }),
			).resolves.toMatchObject({
				err: {
					key: universeCurrent().key,
					kind: "retirementRejected",
					message: "Universe removal is not available at this time.",
				},
				success: false,
			});
		},
	);

	it("should drop only a successful place retirement when a sibling retirement fails", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const failed = placeCurrent({
			key: asResourceKey("failed"),
			placeId: asRobloxAssetId("999"),
		});
		const initial = {
			...initialState(),
			pendingRebuild: new Set([CURRENT.key, failed.key]),
			realDisplay: {
				...initialState().realDisplay,
				"place:failed": { displayName: "Keep me" },
			},
			resources: [CURRENT, failed],
		};
		const store = fakeStateStore({ initial: { production: initial } });
		const http = createFakeHttpClient()
			.mockResponse({ body: validPlaceBody({ root: false }), status: 200 })
			.mockApiError({ message: "Forbidden", statusCode: 403 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const result = await deploy({
			config: { ...CONFIG, places: { ...CONFIG.places, failed: { retired: true } } },
			environment: "production",
			live: false,
			readFile: noFilesAsync,
			registry: registry(http),
			statePort: store.port,
		});

		expect(result).toMatchObject({
			err: {
				cause: { failures: [{ key: "failed", kind: "driverFailure" }] },
				kind: "applyFailed",
			},
			success: false,
		});
		expect(store.states.get("production")).toStrictEqual({
			environment: "production",
			pendingRebuild: new Set([failed.key]),
			realDisplay: { "place:failed": { displayName: "Keep me" } },
			resources: [failed],
			version: 1,
		});
		expect(http.requests.map(({ request }) => [request.method, request.url])).toStrictEqual([
			["GET", "/cloud/v2/universes/123/places/4711"],
			["GET", "/cloud/v2/universes/123/places/999"],
			[
				"PATCH",
				"/cloud/v2/universes/123/places/4711?updateMask=description,displayName,serverSize",
			],
		]);
	});

	it("should allow a managed non-root retire and an absent marker while leaving root untrack explicit", ({
		expect,
	}) => {
		expect.assertions(1);

		const universe = universeCurrent({ outputs: { rootPlaceId: asRobloxAssetId("999") } });
		const root = placeCurrent({ key: asResourceKey("root"), placeId: asRobloxAssetId("999") });

		expect(
			diff(
				[
					universeDesired(),
					{ key: CURRENT.key, kind: "place", retired: true },
					{ key: asResourceKey("absent"), kind: "place", retired: true },
					{ key: root.key, kind: "place", retired: "untrack" },
				],
				[universe, CURRENT, root],
			),
		).toStrictEqual([
			{ key: universe.key, kind: "universe", type: "noop" },
			{ key: CURRENT.key, current: CURRENT, type: "retire" },
			{ key: "absent", kind: "place", type: "noop" },
			{ key: root.key, current: root, type: "untrack" },
		]);
	});

	it.for([{}, { movedFrom: "previous" }])(
		"should retire one place while preserving a sibling rename with movedFrom %s",
		async (rename, { expect }) => {
			expect.hasAssertions();

			const sibling = placeCurrent({
				key: asResourceKey("previous"),
				placeId: asRobloxAssetId("999"),
			});
			const initial = {
				...initialState(),
				pendingRebuild: new Set([CURRENT.key, sibling.key]),
				realDisplay: {
					...initialState().realDisplay,
					"place:previous": { displayName: "Real sibling" },
				},
				resources: [CURRENT, sibling],
			};
			const store = fakeStateStore({ initial: { production: initial } });
			const http = createFakeHttpClient()
				.mockResponse({ body: validPlaceBody({ root: false }), status: 200 })
				.mockResponse({ body: validPlaceBody(), status: 200 });
			const result = await provision({
				config: {
					...CONFIG,
					environments: { production: { places: { renamed: { placeId: "999" } } } },
					places: {
						...CONFIG.places,
						renamed: {
							filePath: "missing.rbxl",
							...rename,
						},
					},
				},
				environment: "production",
				live: false,
				readFile: noFilesAsync,
				registry: registry(http),
				statePort: store.port,
			});

			expect(result).toStrictEqual({
				data: {
					environment: "production",
					pendingRebuild: new Set(["renamed"]),
					realDisplay: { "place:renamed": { displayName: "Real sibling" } },
					resources: [{ ...sibling, key: "renamed" }],
					version: 1,
				},
				success: true,
			});
			expect(http.requests.map(({ request }) => request.method)).toStrictEqual([
				"GET",
				"PATCH",
			]);
		},
	);

	it("should retain a failed retirement checkpoint during provision", async ({ expect }) => {
		expect.hasAssertions();

		const http = createFakeHttpClient().mockApiError({ message: "Forbidden", statusCode: 403 });
		const initial = initialState();
		const store = fakeStateStore({ initial: { production: initial } });
		const result = await provision({
			config: CONFIG,
			environment: "production",
			live: false,
			readFile: noFilesAsync,
			registry: registry(http),
			statePort: store.port,
		});

		expect(result).toMatchObject({ err: { kind: "applyFailed" }, success: false });
		expect(store.states.get("production")).toStrictEqual(initial);
	});

	it.for(FAILURES)(
		"should retain failed $failure retirement metadata and pending rebuild, then converge on retry",
		async ({ arrange, methods }, { expect }) => {
			expect.hasAssertions();

			const http = createFakeHttpClient();
			arrange(http);

			const initial = initialState();
			const store = fakeStateStore({ initial: { production: initial } });
			const options = {
				config: CONFIG,
				environment: "production",
				live: false,
				readFile: noFilesAsync,
				registry: registry(http),
				statePort: store.port,
			};
			const result = await deploy(options);

			expect(result).toMatchObject({
				err: {
					cause: { failures: [{ key: CURRENT.key, kind: "driverFailure" }] },
					kind: "applyFailed",
				},
				success: false,
			});
			expect([
				store.states.get("production"),
				http.requests.map(({ request }) => request.method),
			]).toStrictEqual([initial, methods]);

			const beforeRetry = http.requests.length;
			http.mockResponse({
				body: validPlaceBody({
					description: "",
					displayName: "zzz_DEPRECATED(2026-10-25 00:00:00)",
					root: false,
					serverSize: 1,
				}),
				status: 200,
			}).mockResponse({ body: validPlaceBody(), status: 200 });
			const retry = await deploy(options);

			expect([
				retry,
				http.requests.slice(beforeRetry).map(({ request }) => request.method),
			]).toStrictEqual([
				{
					data: { environment: "production", resources: [], version: 1 },
					success: true,
				},
				["GET", "PATCH"],
			]);

			const afterRetry = http.requests.length;

			await expect(deploy(options)).resolves.toStrictEqual(retry);
			expect(http.requests).toHaveLength(afterRetry);
		},
	);

	it("should preserve the recovery snapshot and fence if the final state write fails", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const http = createFakeHttpClient()
			.mockResponse({ body: validPlaceBody({ root: false }), status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const initial = initialState();
		const store = fakeStateStore({
			initial: { production: initial },
			refuseWrite: {
				production: { file: "production.json", kind: "stateConflict", reason: "Moved" },
			},
		});
		const result = await deploy({
			config: CONFIG,
			environment: "production",
			live: false,
			readFile: noFilesAsync,
			registry: registry(http),
			statePort: store.port,
		});

		expect(result).toMatchObject({
			err: {
				kind: "stateWriteFailed",
				unsavedState: { environment: "production", resources: [], version: 1 },
			},
			success: false,
		});
		expect(store.states.get("production")).toBe(initial);
		expect(store.writes).toStrictEqual([
			{ environment: "production", expected: { kind: "present", token: "production-1" } },
		]);
	});

	it.for([{}, { movedFrom: "start-place" }])(
		"should refuse retiring a place another declared artifact still adopts with movedFrom %s before provision writes anything",
		async (rename, { expect }) => {
			expect.hasAssertions();

			const http = createFakeHttpClient();
			const initial = initialState();
			const store = fakeStateStore({ initial: { production: initial } });
			const result = await provision({
				config: {
					...CONFIG,
					environments: { production: { places: { adopted: { placeId: "4711" } } } },
					places: {
						...CONFIG.places,
						adopted: {
							filePath: "missing.rbxl",
							...rename,
						},
					},
				},
				environment: "production",
				live: false,
				readFile: noFilesAsync,
				registry: registry(http),
				statePort: store.port,
			});

			expect(result).toMatchObject({
				err: {
					cause: {
						key: CURRENT.key,
						kind: "retirementRejected",
						message:
							"Cannot retire place 'start-place' (4711): it is still adopted by place 'adopted'.",
					},
					kind: "buildDesiredFailed",
				},
				success: false,
			});
			expect(store.writes).toStrictEqual([]);
			expect(http.requests).toStrictEqual([]);
		},
	);

	it.for([deploy, provision, publish, previewDiffAsync])(
		"should refuse a managed root before any operation in %s",
		async (run, { expect }) => {
			expect.hasAssertions();

			const initial = {
				...initialState(),
				resources: [
					universeCurrent({ outputs: { rootPlaceId: CURRENT.placeId } }),
					placeCurrent({ key: asResourceKey("other"), placeId: asRobloxAssetId("999") }),
					CURRENT,
				],
			};
			const store = fakeStateStore({ initial: { production: initial } });
			const http = createFakeHttpClient();
			const result = await run({
				config: {
					...CONFIG,
					products: { fresh: { name: "Fresh", description: "New" } },
					universe: { displayName: "Changed universe", universeId: "1234567890" },
				},
				environment: "production",
				readFile: noFilesAsync,
				registry: registry(http),
				statePort: store.port,
			});

			expect(result).toMatchObject({
				err: {
					cause: {
						key: CURRENT.key,
						kind: "retirementRejected",
						message:
							"Cannot retire root place 'start-place' (4711): Roblox derives the experience name and description from it.",
					},
					kind: "buildDesiredFailed",
				},
				success: false,
			});
			expect(http.requests).toStrictEqual([]);
			expect(store.writes).toStrictEqual([]);
			expect(store.states.get("production")).toBe(initial);
		},
	);

	it("should reject managed-root retirement through public diff", ({ expect }) => {
		expect.assertions(1);
		expect(() => {
			return diff(
				[
					{ key: CURRENT.key, kind: "place", retired: true },
					universeDesired(),
					gamePassDesired({ key: CURRENT.key }),
				],
				[
					gamePassCurrent({ key: CURRENT.key }),
					universeCurrent({ outputs: { rootPlaceId: CURRENT.placeId } }),
					CURRENT,
				],
			);
		}).toThrow(
			"Cannot retire root place 'start-place' (4711): Roblox derives the experience name and description from it.",
		);
	});

	it("should match retirement protection by kind as well as key", ({ expect }) => {
		expect.assertions(1);

		const pass = gamePassCurrent({ key: CURRENT.key });

		expect(
			diff(
				[
					{ key: pass.key, kind: "gamePass", retired: true },
					placeDesired(),
					universeDesired(),
				],
				[pass, CURRENT, universeCurrent({ outputs: { rootPlaceId: CURRENT.placeId } })],
			),
		).toStrictEqual([
			{ key: pass.key, current: pass, type: "retire" },
			{ key: CURRENT.key, kind: "place", type: "noop" },
			{ key: "main", kind: "universe", type: "noop" },
		]);
	});

	it("should leave an absent retirement marker harmless beside a managed root place", ({
		expect,
	}) => {
		expect.assertions(1);
		expect(
			diff(
				[
					{ key: asResourceKey("absent"), kind: "place", retired: true },
					universeDesired(),
					placeDesired(),
				],
				[universeCurrent({ outputs: { rootPlaceId: CURRENT.placeId } }), CURRENT],
			),
		).toStrictEqual([
			{ key: "absent", kind: "place", type: "noop" },
			{ key: "main", kind: "universe", type: "noop" },
			{ key: CURRENT.key, kind: "place", type: "noop" },
		]);
	});

	it("should fail an unmanaged root retirement before writing the place and continue unrelated operations", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const http = createFakeHttpClient()
			.mockResponse({
				body: validDeveloperProductBody({ name: "Fresh" }),
				status: 200,
			})
			.mockResponse({
				body: validPlaceBody({ root: true }),
				status: 200,
			});
		const sibling = placeCurrent({
			key: asResourceKey("sibling"),
			placeId: asRobloxAssetId("999"),
		});
		const initial = { ...initialState(), resources: [CURRENT, sibling] };
		const store = fakeStateStore({ initial: { production: initial } });
		const result = await deploy({
			config: {
				...CONFIG,
				places: { ...CONFIG.places, sibling: { retired: "untrack" } },
				products: { fresh: { name: "Fresh", description: "New" } },
			},
			environment: "production",
			live: false,
			readFile: noFilesAsync,
			registry: registry(http),
			statePort: store.port,
		});

		expect(result).toMatchObject({
			err: {
				cause: {
					failures: [
						{
							key: CURRENT.key,
							cause: {
								message:
									"Cannot retire root place 'start-place' (4711): Roblox derives the experience name and description from it.",
							},
							kind: "driverFailure",
						},
					],
				},
				kind: "applyFailed",
			},
			success: false,
		});
		expect(http.requests.map(({ request }) => [request.method, request.url])).toStrictEqual([
			["POST", "/developer-products/v2/universes/123/developer-products"],
			["GET", "/cloud/v2/universes/123/places/4711"],
		]);
		expect(store.states.get("production")).toStrictEqual({
			...initial,
			resources: [
				CURRENT,
				{
					key: "fresh",
					name: "Fresh",
					description: "New",
					isManagedPricingEnabled: false,
					kind: "developerProduct",
					outputs: { iconImageAssetId: "67890", productId: "12345" },
					price: undefined,
				},
			],
		});
	});

	it.for([
		{ name: "zzz_DEPRECATED(2026-10-26 12:34:56.123)", time: "2026-10-26T12:34:56.123Z" },
		{ name: "zzz_DEPRECATED(2026-10-26 12:34:56)", time: "2026-10-26T12:34:56.000Z" },
	])(
		"should retire a non-root place using metadata only at %s and drop its saved bookkeeping",
		async ({ name, time }, { expect, onTestFinished }) => {
			expect.hasAssertions();

			vi.useFakeTimers({ toFake: ["Date"] });
			vi.setSystemTime(new Date(time));
			onTestFinished(() => {
				vi.useRealTimers();
			});
			const http = createFakeHttpClient()
				.mockResponse({ body: validPlaceBody({ root: false }), status: 200 })
				.mockResponse({ body: validPlaceBody(), status: 200 });
			const store = fakeStateStore({ initial: { production: initialState() } });
			const result = await deploy({
				config: CONFIG,
				environment: "production",
				live: false,
				readFile: noFilesAsync,
				registry: registry(http),
				statePort: store.port,
			});
			assert(result.success);

			expect(result.data).toStrictEqual({
				environment: "production",
				resources: [],
				version: 1,
			});
			expect(store.states.get("production")).toStrictEqual(result.data);
			expect(store.writes).toStrictEqual([
				{ environment: "production", expected: { kind: "present", token: "production-1" } },
			]);
			expect(
				http.requests.map(({ request }) => [request.method, request.url, request.body]),
			).toStrictEqual([
				["GET", "/cloud/v2/universes/123/places/4711", undefined],
				[
					"PATCH",
					"/cloud/v2/universes/123/places/4711?updateMask=description,displayName,serverSize",
					{
						description: "",
						displayName: name,
						serverSize: 1,
					},
				],
			]);
		},
	);

	it("should hide a provisioned place, remove its icon and drop its State entry", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const http = createFakeHttpClient()
			.mockResponse({ body: validPlaceBody({ root: false }), status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const assetsHttp = mockIconUpdate(createFakeHttpClient(), "4711");
		const store = fakeStateStore({ initial: { production: provisionedState() } });
		const result = await deploy({
			config: CONFIG,
			environment: "production",
			live: false,
			readFile: noFilesAsync,
			registry: registry(http, assetsHttp),
			statePort: store.port,
		});

		expect(result).toStrictEqual({
			data: { environment: "production", resources: [], version: 1 },
			success: true,
		});
		expect(store.states.get("production")).toStrictEqual({
			environment: "production",
			resources: [],
			version: 1,
		});
		expect(placeRequests(http)).toStrictEqual([
			["GET", "/cloud/v2/universes/123/places/4711", undefined],
			RETIRED_PROVISIONED_PATCH,
		]);
		expect(requestLines(assetsHttp)).toStrictEqual([
			"PATCH /assets/v1/assets/4711?updateMask=icon",
			"GET /assets/v1/operations/op-update",
		]);
		await expect(formRequestPartAsync(assetsHttp, 0)).resolves.toStrictEqual({
			assetId: "4711",
			icon: "",
		});
	});

	it("should report that a retired provisioned place stays live on Roblox", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const http = createFakeHttpClient()
			.mockResponse({ body: validPlaceBody({ root: false }), status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const assetsHttp = mockIconUpdate(createFakeHttpClient(), "4711");
		const clack = fakeClackPort();
		const clackProgress = createClackProgressAdapter({ clack });
		const events: Array<ProgressEvent> = [];
		const result = await deploy({
			config: CONFIG,
			environment: "production",
			live: false,
			progress: {
				emit(event) {
					events.push(event);
					clackProgress.emit(event);
				},
			},
			readFile: noFilesAsync,
			registry: registry(http, assetsHttp),
			statePort: fakeStateStore({ initial: { production: provisionedState() } }).port,
		});

		assert(result.success, JSON.stringify(result));

		expect(events).toContainEqual(
			expect.objectContaining({
				kind: "resourceOpSucceeded",
				opType: "retire",
				resourceKind: "place",
				robloxId: "4711",
				staysLive: true,
			}),
		);
		expect(clack.logSuccess).toHaveBeenCalledWith(
			"place.start-place Old arena (id 4711) retired; the place stays live on Roblox: Open Cloud cannot delete it",
		);
	});

	it("should not report an adopted place as staying live", async ({ expect }) => {
		expect.hasAssertions();

		const http = createFakeHttpClient()
			.mockResponse({ body: validPlaceBody({ root: false }), status: 200 })
			.mockResponse({ body: validPlaceBody(), status: 200 });
		const events: Array<ProgressEvent> = [];
		const result = await deploy({
			config: CONFIG,
			environment: "production",
			live: false,
			progress: {
				emit(event) {
					events.push(event);
				},
			},
			readFile: noFilesAsync,
			registry: registry(http),
			statePort: fakeStateStore({ initial: { production: initialState() } }).port,
		});

		assert(result.success, JSON.stringify(result));

		expect(events).toContainEqual({
			key: CURRENT.key,
			name: "Old arena",
			environment: "production",
			kind: "resourceOpSucceeded",
			opType: "retire",
			resourceKind: "place",
			robloxId: "4711",
		});
	});

	it.for([
		{
			arrange: (http: FakeHttpClient, assetsHttp: FakeHttpClient) => {
				http.mockResponse({
					body: validPlaceBody({ root: false }),
					status: 200,
				}).mockApiError({ message: "Retire rejected", statusCode: 409 });
				return assetsHttp;
			},
			assets: [],
			failure: "rename",
		},
		{
			arrange: (http: FakeHttpClient, assetsHttp: FakeHttpClient) => {
				http.mockResponse({
					body: validPlaceBody({ root: false }),
					status: 200,
				}).mockResponse({
					body: validPlaceBody(),
					status: 200,
				});
				return assetsHttp.mockApiError({ message: "Forbidden", statusCode: 403 });
			},
			assets: ["PATCH /assets/v1/assets/4711?updateMask=icon"],
			failure: "icon removal",
		},
	])(
		"should keep the State entry of a provisioned place when its $failure fails, then converge on retry",
		async ({ arrange, assets }, { expect }) => {
			expect.hasAssertions();

			const http = createFakeHttpClient();
			const assetsHttp = createFakeHttpClient();
			arrange(http, assetsHttp);
			const initial = provisionedState();
			const store = fakeStateStore({ initial: { production: initial } });
			const options = {
				config: CONFIG,
				environment: "production",
				live: false,
				readFile: noFilesAsync,
				registry: registry(http, assetsHttp),
				statePort: store.port,
			};
			const result = await deploy(options);

			expect(result).toMatchObject({
				err: {
					cause: { failures: [{ key: PROVISIONED.key, kind: "driverFailure" }] },
					kind: "applyFailed",
				},
				success: false,
			});
			expect([store.states.get("production"), requestLines(assetsHttp)]).toStrictEqual([
				initial,
				assets,
			]);

			const beforePlaces = http.requests.length;
			const beforeAssets = assetsHttp.requests.length;
			http.mockResponse({ body: validPlaceBody({ root: false }), status: 200 }).mockResponse({
				body: validPlaceBody(),
				status: 200,
			});
			mockIconUpdate(assetsHttp, "4711");
			const retry = await deploy(options);

			expect(retry).toStrictEqual({
				data: { environment: "production", resources: [], version: 1 },
				success: true,
			});
			expect([
				placeRequests(http).slice(beforePlaces),
				requestLines(assetsHttp).slice(beforeAssets),
			]).toStrictEqual([
				[
					["GET", "/cloud/v2/universes/123/places/4711", undefined],
					RETIRED_PROVISIONED_PATCH,
				],
				[
					"PATCH /assets/v1/assets/4711?updateMask=icon",
					"GET /assets/v1/operations/op-update",
				],
			]);
		},
	);

	it("should send nothing and keep the State entry of a provisioned place when the driver has no assets client", async ({
		expect,
	}) => {
		expect.hasAssertions();

		const http = createFakeHttpClient();
		const initial = provisionedState();
		const store = fakeStateStore({ initial: { production: initial } });
		const result = await deploy({
			config: CONFIG,
			environment: "production",
			live: false,
			readFile: noFilesAsync,
			registry: registry(http),
			statePort: store.port,
		});

		expect(result).toMatchObject({
			err: {
				cause: {
					failures: [
						{
							key: PROVISIONED.key,
							cause: {
								message:
									"Place driver needs an assets client to remove the icon of retired place 'start-place'",
							},
							kind: "driverFailure",
						},
					],
				},
				kind: "applyFailed",
			},
			success: false,
		});
		expect(store.states.get("production")).toStrictEqual(initial);
		expect(http.requests).toStrictEqual([]);
	});
});
