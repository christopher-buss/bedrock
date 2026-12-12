import { ApiError } from "@bedrock-rbx/ocale";
import { PlacesClient } from "@bedrock-rbx/ocale/places";
import { createFakeHttpClient, validPlaceBody } from "@bedrock-rbx/ocale/testing";

import type { Except } from "type-fest";
import { assert, describe, it, vi } from "vitest";

import { placeCurrent, placeDesired } from "#tests/helpers/resources";
import type { PlaceDesiredState } from "../core/resources.ts";
import { asRobloxAssetId, asSha256Hex } from "../types/ids.ts";
import {
	createPlaceDriver,
	type PlaceDriverDeps as PlaceDriverDependencies,
} from "./place-driver.ts";

const UNIVERSE_ID = asRobloxAssetId("1234567890");
const PLACE_ID = asRobloxAssetId("4711");
const RBXL_SIGNATURE = new Uint8Array([
	0x3c, 0x72, 0x6f, 0x62, 0x6c, 0x6f, 0x78, 0x21, 0x89, 0xff, 0x0d, 0x0a, 0x1a, 0x0a,
]);
const NEW_PLACE_ID = "777";
const RBXLX_SIGNATURE = new Uint8Array([0x3c, 0x72, 0x6f, 0x62, 0x6c, 0x6f, 0x78, 0x20]);

function makeDriver(overrides?: Partial<Except<PlaceDriverDependencies, "client">>) {
	const http = createFakeHttpClient();
	const driver = createPlaceDriver({
		client: new PlacesClient({
			credential: { apiKey: "test-api-key", kind: "apiKey" },
			httpClient: http,
			sleep: async () => {},
		}),
		readFile: async () => RBXL_SIGNATURE,
		universeId: UNIVERSE_ID,
		...overrides,
	});
	return { driver, http };
}

describe(createPlaceDriver, () => {
	it("should publish an rbxl place and return a PlaceOutputs-shaped current state", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { driver, http } = makeDriver();
		http.mockResponse({ body: { versionNumber: 3 }, status: 200 });

		const desired = placeDesired();
		const result = await driver.create(desired);

		assert(result.success);

		expect(result.data).toStrictEqual({
			...desired,
			outputs: { versionNumber: 3 },
		});
		expect(http.requests).toHaveLength(1);
	});

	it("should POST to the place publish endpoint with content-type application/octet-stream for rbxl", async ({
		expect,
	}) => {
		expect.assertions(3);

		const { driver, http } = makeDriver();
		http.mockResponse({ body: { versionNumber: 1 }, status: 200 });

		await driver.create(placeDesired());

		const captured = http.requests[0]!;

		expect(captured.request.method).toBe("POST");
		expect(captured.request.url).toBe(
			`/universes/v1/${UNIVERSE_ID}/places/${PLACE_ID}/versions?versionType=Published`,
		);
		expect(captured.request.headers!["content-type"]).toBe("application/octet-stream");
	});

	it("should detect rbxlx from the filename and send application/xml", async ({ expect }) => {
		expect.assertions(1);

		const { driver, http } = makeDriver({ readFile: async () => RBXLX_SIGNATURE });
		http.mockResponse({ body: { versionNumber: 1 }, status: 200 });

		await driver.create(placeDesired({ filePath: "places/start.rbxlx" }));

		expect(http.requests[0]!.request.headers!["content-type"]).toBe("application/xml");
	});

	it("should return an ApiError for unsupported file extensions without hitting the network", async ({
		expect,
	}) => {
		expect.assertions(3);

		const { driver, http } = makeDriver();

		const result = await driver.create(placeDesired({ filePath: "places/start.txt" }));

		assert(!result.success);

		expect(result.err).toBeInstanceOf(ApiError);
		expect(result.err.message).toMatch(/Unsupported place file extension/);
		expect(http.requests).toBeEmpty();
	});

	it("should pass through an OpenCloudError when the ocale client returns an error", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { driver, http } = makeDriver();
		http.mockApiError({ message: "boom", statusCode: 500 });

		const result = await driver.create(placeDesired());

		assert(!result.success);
		assert(result.err instanceof ApiError);

		expect(result.err.message).toBe("boom");
		expect(result.err.statusCode).toBe(500);
	});

	it("should propagate readFile rejections without calling ocale", async ({ expect }) => {
		expect.assertions(2);

		const fsError = new Error("ENOENT: no such file or directory");
		const { driver, http } = makeDriver({
			readFile: async () => {
				throw fsError;
			},
		});

		await expect(driver.create(placeDesired())).rejects.toBe(fsError);
		expect(http.requests).toBeEmpty();
	});

	it("should treat update identically to create for a file-backed publish", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { driver, http } = makeDriver();
		http.mockResponse({ body: { versionNumber: 7 }, status: 200 });

		assert(driver.update !== undefined);

		const desired = placeDesired();
		const result = await driver.update(placeCurrent({ ...desired }), desired);

		assert(result.success);

		expect(result.data.outputs.versionNumber).toBe(7);
		expect(http.requests).toHaveLength(1);
	});

	it("should issue a PATCH with displayName only after publish when only displayName is declared", async ({
		expect,
	}) => {
		expect.assertions(4);

		const { driver, http } = makeDriver();
		http.mockResponse({ body: { versionNumber: 1 }, status: 200 });
		http.mockResponse({
			body: validPlaceBody({ displayName: "Lobby" }),
			status: 200,
		});

		const result = await driver.create(placeDesired({ displayName: "Lobby" }));

		assert(result.success);

		expect(http.requests).toHaveLength(2);
		expect(http.requests[1]!.request.method).toBe("PATCH");
		expect(http.requests[1]!.request.url).toBe(
			`/cloud/v2/universes/${UNIVERSE_ID}/places/${PLACE_ID}?updateMask=displayName`,
		);
		expect(http.requests[1]!.request.body).toStrictEqual({ displayName: "Lobby" });
	});

	it("should forward every declared metadata field in the PATCH body and updateMask", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { driver, http } = makeDriver();
		http.mockResponse({
			body: validPlaceBody({
				description: "Updated body.",
				displayName: "Lobby v2",
				serverSize: 25,
			}),
			status: 200,
		});

		assert(driver.update !== undefined);

		await driver.update(
			placeCurrent(),
			placeDesired({
				description: "Updated body.",
				displayName: "Lobby v2",
				serverSize: 25,
			}),
		);

		expect(http.requests[0]!.request.url).toBe(
			`/cloud/v2/universes/${UNIVERSE_ID}/places/${PLACE_ID}?updateMask=displayName,description,serverSize`,
		);
		expect(http.requests[0]!.request.body).toStrictEqual({
			description: "Updated body.",
			displayName: "Lobby v2",
			serverSize: 25,
		});
	});

	it("should still PATCH metadata when only description differs and the file hash is unchanged", async ({
		expect,
	}) => {
		expect.assertions(3);

		const { driver, http } = makeDriver();
		http.mockResponse({
			body: validPlaceBody({ description: "Updated body." }),
			status: 200,
		});

		assert(driver.update !== undefined);

		await driver.update(placeCurrent(), placeDesired({ description: "Updated body." }));

		expect(http.requests).toHaveLength(1);
		expect(http.requests[0]!.request.url).toBe(
			`/cloud/v2/universes/${UNIVERSE_ID}/places/${PLACE_ID}?updateMask=description`,
		);
		expect(http.requests[0]!.request.body).toStrictEqual({ description: "Updated body." });
	});

	it("should skip the metadata PATCH on update when only the file hash changed", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { driver, http } = makeDriver();
		http.mockResponse({ body: { versionNumber: 4 }, status: 200 });

		assert(driver.update !== undefined);

		const current = placeCurrent({
			description: "Body.",
			displayName: "Lobby",
			fileHash: asSha256Hex(
				"0000000000000000000000000000000000000000000000000000000000000000",
			),
			serverSize: 25,
		});
		const result = await driver.update(
			current,
			placeDesired({ description: "Body.", displayName: "Lobby", serverSize: 25 }),
		);

		assert(result.success);

		expect(http.requests).toHaveLength(1);
		expect(http.requests[0]!.request.method).toBe("POST");
	});

	it("should omit unchanged metadata fields from the updateMask on update", async ({
		expect,
	}) => {
		expect.assertions(3);

		const { driver, http } = makeDriver();
		http.mockResponse({
			body: validPlaceBody({ description: "New body." }),
			status: 200,
		});

		assert(driver.update !== undefined);

		const current = placeCurrent({
			description: "Old body.",
			displayName: "Lobby",
			serverSize: 25,
		});
		await driver.update(
			current,
			placeDesired({ description: "New body.", displayName: "Lobby", serverSize: 25 }),
		);

		expect(http.requests).toHaveLength(1);
		expect(http.requests[0]!.request.url).toBe(
			`/cloud/v2/universes/${UNIVERSE_ID}/places/${PLACE_ID}?updateMask=description`,
		);
		expect(http.requests[0]!.request.body).toStrictEqual({ description: "New body." });
	});

	it("should surface a Result.err when the metadata PATCH fails after a successful publish", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { driver, http } = makeDriver();
		http.mockResponse({ body: { versionNumber: 1 }, status: 200 });
		http.mockApiError({
			code: "INVALID_ARGUMENT",
			message: "displayName too long",
			statusCode: 400,
		});

		const result = await driver.create(placeDesired({ displayName: "X" }));

		assert(!result.success);

		expect(http.requests).toHaveLength(2);
		expect(result.err.message).toContain("displayName too long");
	});

	it("should publish the supplied artifact bytes instead of reading the file on create", async ({
		expect,
	}) => {
		expect.assertions(2);

		const rebuilt = Uint8Array.from([...RBXL_SIGNATURE, 0xaa, 0xbb]);
		const { driver, http } = makeDriver({
			readFile: async () => {
				throw new Error("readFile must not run when an artifact is supplied");
			},
		});
		http.mockResponse({ body: { versionNumber: 4 }, status: 200 });

		const result = await driver.create(placeDesired(), { artifact: rebuilt });

		assert(result.success);

		expect(result.data.outputs.versionNumber).toBe(4);
		expect(http.requests[0]!.request.body).toStrictEqual(Uint8Array.from(rebuilt));
	});

	it("should publish supplied artifact bytes during a metadata update instead of reading the file", async ({
		expect,
	}) => {
		expect.assertions(2);

		const rebuilt = Uint8Array.from([...RBXL_SIGNATURE, 0xcc]);
		const { driver, http } = makeDriver({
			readFile: async () => {
				throw new Error("readFile must not run when an artifact is supplied");
			},
		});
		http.mockResponse({ body: { versionNumber: 7 }, status: 200 });
		http.mockResponse({ body: validPlaceBody({ description: "New metadata" }), status: 200 });

		assert(driver.update !== undefined);

		await driver.update(placeCurrent(), placeDesired({ description: "New metadata" }), {
			artifact: rebuilt,
		});

		expect(http.requests[0]!.request.body).toStrictEqual(Uint8Array.from(rebuilt));
		expect(http.requests.map(({ request }) => request.method)).toStrictEqual(["POST", "PATCH"]);
	});

	it("should send the apply signal on each request of a retirement", async ({ expect }) => {
		expect.assertions(3);

		const { driver, http } = makeDriver();
		http.mockResponse({ body: validPlaceBody({ root: false }), status: 200 });
		http.mockResponse({ body: validPlaceBody(), status: 200 });
		const controller = new AbortController();
		await driver.retire(placeCurrent(), { signal: controller.signal });
		controller.abort();

		expect(http.requests).toHaveLength(2);
		expect(http.requests[0]!.config.signal!.aborted).toBeTrue();
		expect(http.requests[1]!.config.signal!.aborted).toBeTrue();
	});

	it("should send the apply signal on the publish and the metadata update, with no time limit", async ({
		expect,
	}) => {
		expect.assertions(4);

		const { driver, http } = makeDriver();
		http.mockResponse({ body: { versionNumber: 7 }, status: 200 });
		http.mockResponse({ body: validPlaceBody({ description: "New metadata" }), status: 200 });
		const controller = new AbortController();

		assert(driver.update !== undefined);

		await driver.update(placeCurrent(), placeDesired({ description: "New metadata" }), {
			artifact: Uint8Array.from(RBXL_SIGNATURE),
			signal: controller.signal,
		});
		controller.abort();

		expect(http.requests).toHaveLength(2);
		expect(http.requests[0]!.config.timeout).toBeUndefined();
		expect(http.requests[0]!.config.signal!.aborted).toBeTrue();
		expect(http.requests[1]!.config.signal!.aborted).toBeTrue();
	});

	it("should fall back to reading the file when no artifact context is supplied", async ({
		expect,
	}) => {
		expect.assertions(2);

		const fromDisk = Uint8Array.from([...RBXL_SIGNATURE, 0x99]);
		const readFile = vi.fn<PlaceDriverDependencies["readFile"]>().mockResolvedValue(fromDisk);
		const { driver, http } = makeDriver({ readFile });
		http.mockResponse({ body: { versionNumber: 1 }, status: 200 });

		await driver.create(placeDesired());

		expect(readFile).toHaveBeenCalledExactlyOnceWith("places/start.rbxl");
		expect(http.requests[0]!.request.body).toStrictEqual(Uint8Array.from(fromDisk));
	});

	describe("list", () => {
		function listPage(ids: ReadonlyArray<number>, nextPageCursor?: string) {
			return {
				data: ids.map((id) => {
					return { id, name: "", description: "", universeId: 123 };
				}),
				...(nextPageCursor === undefined ? {} : { nextPageCursor }),
			};
		}

		it("should list every page and read each place's metadata", async ({ expect }) => {
			expect.assertions(3);

			const { driver, http } = makeDriver();
			http.mockResponse({ body: listPage([11], "cursor-2"), status: 200 })
				.mockResponse({ body: listPage([12]), status: 200 })
				.mockResponse({
					body: validPlaceBody({
						description: "Lobby text.",
						displayName: "Lobby",
						path: "universes/1234567890/places/11",
						serverSize: 40,
					}),
					status: 200,
				})
				.mockResponse({
					body: validPlaceBody({
						description: "",
						displayName: "Arena",
						path: "universes/1234567890/places/12",
						serverSize: undefined,
					}),
					status: 200,
				});

			assert(driver.list !== undefined);

			const result = await driver.list();

			assert(result.success);

			expect([...result.data]).toStrictEqual([
				[
					"11",
					{
						description: "Lobby text.",
						displayName: "Lobby",
						kind: "place",
						outputs: {},
						serverSize: 40,
					},
				],
				[
					"12",
					{
						description: "",
						displayName: "Arena",
						kind: "place",
						outputs: {},
						serverSize: undefined,
					},
				],
			]);
			expect(http.requests[1]!.request.url).toContain("cursor=cursor-2");
			expect(http.requests[3]!.request.url).toBe(
				`/cloud/v2/universes/${UNIVERSE_ID}/places/12`,
			);
		});

		it("should leave out a listed place that is gone when read", async ({ expect }) => {
			expect.assertions(1);

			const { driver, http } = makeDriver();
			http.mockResponse({ body: listPage([11]), status: 200 }).mockApiError({
				statusCode: 404,
			});

			const result = await driver.list!();

			assert(result.success);

			expect(result.data.size).toBe(0);
		});

		it("should return the failure of a page or a place read", async ({ expect }) => {
			expect.assertions(2);

			const failedPage = makeDriver();
			failedPage.http.mockApiError({ statusCode: 400 });
			const failedRead = makeDriver();
			failedRead.http
				.mockResponse({ body: listPage([11]), status: 200 })
				.mockApiError({ statusCode: 403 });

			const page = await failedPage.driver.list!();
			const read = await failedRead.driver.list!();

			expect(page.success).toBeFalse();
			expect(read.success).toBeFalse();
		});
	});

	describe("config-only place", () => {
		const configOnly = { fileHash: undefined, filePath: undefined };

		it("should PATCH metadata without publishing a version on create", async ({ expect }) => {
			expect.assertions(4);

			const readFile = vi
				.fn<PlaceDriverDependencies["readFile"]>()
				.mockResolvedValue(RBXL_SIGNATURE);
			const { driver, http } = makeDriver({ readFile });
			http.mockResponse({ body: validPlaceBody({ displayName: "Lobby" }), status: 200 });

			const result = await driver.create(
				placeDesired({ ...configOnly, displayName: "Lobby" }),
			);

			assert(result.success);

			expect(readFile).not.toHaveBeenCalled();
			expect(http.requests).toHaveLength(1);
			expect(http.requests[0]!.request.url).toBe(
				`/cloud/v2/universes/${UNIVERSE_ID}/places/${PLACE_ID}?updateMask=displayName`,
			);
			expect(result.data.outputs.versionNumber).toBeUndefined();
		});

		it("should carry the recorded version number forward on update", async ({ expect }) => {
			expect.assertions(2);

			const { driver, http } = makeDriver();
			http.mockResponse({ body: validPlaceBody({ description: "New body." }), status: 200 });

			assert(driver.update !== undefined);

			const result = await driver.update(
				placeCurrent({ ...configOnly, outputs: { versionNumber: 9 } }),
				placeDesired({ ...configOnly, description: "New body." }),
			);

			assert(result.success);

			expect(result.data.outputs.versionNumber).toBe(9);
			expect(http.requests[0]!.request.method).toBe("PATCH");
		});

		it("should issue no request at all when nothing is declared to patch", async ({
			expect,
		}) => {
			expect.assertions(2);

			const { driver, http } = makeDriver();

			const result = await driver.create(placeDesired(configOnly));

			assert(result.success);

			expect(http.requests).toBeEmpty();
			expect(result.data.outputs.versionNumber).toBeUndefined();
		});
	});

	describe("provisioned place with a file", () => {
		function provisionedDesired(overrides?: Partial<PlaceDesiredState>): PlaceDesiredState {
			const { placeId: _adopted, ...provisioned } = placeDesired(overrides);
			return provisioned;
		}

		it("should report the new place through onCreated right after the create and again before publishing its file", async ({
			expect,
		}) => {
			expect.assertions(4);

			const onCreated = vi.fn<(state: unknown) => Promise<void>>(async () => {});
			const { driver, http } = makeDriver();
			http.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 })
				.mockResponse({ body: validPlaceBody({ displayName: "Lobby" }), status: 200 })
				.mockApiError({ statusCode: 400 });

			const result = await driver.create(provisionedDesired({ displayName: "Lobby" }), {
				onCreated,
			});

			expect(result.success).toBeFalse();
			expect(onCreated).toHaveBeenNthCalledWith(
				1,
				expect.objectContaining({
					displayName: undefined,
					outputs: { placeId: NEW_PLACE_ID, versionNumber: undefined },
				}),
			);
			expect(onCreated).toHaveBeenLastCalledWith(
				expect.objectContaining({
					displayName: "Lobby",
					fileHash: undefined,
					filePath: undefined,
					outputs: { placeId: NEW_PLACE_ID, versionNumber: undefined },
				}),
			);
			expect(http.requests.map(({ request }) => request.method)).toStrictEqual([
				"POST",
				"PATCH",
				"POST",
			]);
		});

		it("should report a config-only place through onCreated once, right after the create", async ({
			expect,
		}) => {
			expect.assertions(2);

			const onCreated = vi.fn<(state: unknown) => Promise<void>>(async () => {});
			const { driver, http } = makeDriver();
			http.mockResponse({ body: { placeId: Number(NEW_PLACE_ID) }, status: 200 });

			const result = await driver.create(
				provisionedDesired({ fileHash: undefined, filePath: undefined }),
				{ onCreated },
			);

			expect(result.success).toBeTrue();
			expect(onCreated).toHaveBeenCalledExactlyOnceWith({
				key: provisionedDesired().key,
				description: undefined,
				displayName: undefined,
				fileHash: undefined,
				filePath: undefined,
				kind: "place",
				outputs: { placeId: NEW_PLACE_ID, versionNumber: undefined },
				serverSize: undefined,
			});
		});

		it("should record the published version and the file of the new place", async ({
			expect,
		}) => {
			expect.assertions(1);

			const { driver, http } = makeDriver();
			http.mockResponse({
				body: { placeId: Number(NEW_PLACE_ID) },
				status: 200,
			}).mockResponse({ body: { versionNumber: 1 }, status: 200 });

			const desired = provisionedDesired();
			const result = await driver.create(desired);

			assert(result.success);

			expect(result.data).toStrictEqual({
				...desired,
				outputs: { placeId: NEW_PLACE_ID, versionNumber: 1 },
			});
		});
	});
});
