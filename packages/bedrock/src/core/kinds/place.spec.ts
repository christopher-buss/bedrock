import { assert, describe, it, vi } from "vitest";

import { placeCurrent, placeDesired } from "#tests/helpers/resources";
import { asResourceKey, asRobloxAssetId, asSha256Hex } from "../../types/ids.ts";
import { changedPlaceMetadata, placeKind } from "./place.ts";

const ALT_HASH = asSha256Hex("a3f2c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852e1b0");

describe("placeKind", () => {
	it("should tag its kind discriminator as place", ({ expect }) => {
		expect.assertions(1);

		expect(placeKind.kind).toBe("place");
	});

	describe("flatten", () => {
		it("should emit a tagged input per entry in config.places with branded placeId", ({
			expect,
		}) => {
			expect.assertions(1);

			expect(
				placeKind.flatten({
					environments: { production: {} },
					places: {
						"start-place": {
							description: "The lobby place.",
							displayName: "Start Place",
							filePath: "places/start.rbxl",
							placeId: "4711",
							serverSize: 50,
						},
					},
				}),
			).toStrictEqual([
				{
					key: asResourceKey("start-place"),
					description: "The lobby place.",
					displayName: "Start Place",
					filePath: "places/start.rbxl",
					kind: "place",
					placeId: asRobloxAssetId("4711"),
					serverSize: 50,
				},
			]);
		});

		it("should propagate undefined for metadata fields the user did not declare", ({
			expect,
		}) => {
			expect.assertions(1);

			expect(
				placeKind.flatten({
					environments: { production: {} },
					places: {
						"start-place": { filePath: "places/start.rbxl", placeId: "4711" },
					},
				}),
			).toStrictEqual([
				{
					key: asResourceKey("start-place"),
					description: undefined,
					displayName: undefined,
					filePath: "places/start.rbxl",
					kind: "place",
					placeId: asRobloxAssetId("4711"),
					serverSize: undefined,
				},
			]);
		});

		it("should emit an undefined filePath for a config-only entry", ({ expect }) => {
			expect.assertions(1);

			expect(
				placeKind.flatten({
					environments: { production: {} },
					places: {
						"start-place": {
							displayName: "Start Place",
							placeId: "4711",
						},
					},
				}),
			).toStrictEqual([
				{
					key: asResourceKey("start-place"),
					description: undefined,
					displayName: "Start Place",
					filePath: undefined,
					kind: "place",
					placeId: asRobloxAssetId("4711"),
					serverSize: undefined,
				},
			]);
		});

		it("should emit an empty list when the config has no places", ({ expect }) => {
			expect.assertions(1);

			expect(placeKind.flatten({ environments: { production: {} } })).toBeEmpty();
		});
	});

	describe("normalize", () => {
		it("should layer a sha256 hex digest of the file bytes onto the desired state", async ({
			expect,
		}) => {
			expect.assertions(1);

			const bytes = new Uint8Array([0x3c, 0x72, 0x6f, 0x62]);
			const result = await placeKind.normalize(
				{
					key: asResourceKey("start-place"),
					description: undefined,
					displayName: undefined,
					filePath: "places/start.rbxl",
					kind: "place",
					placeId: asRobloxAssetId("4711"),
					serverSize: undefined,
				},
				{ readFile: async () => bytes },
			);

			assert(result.success);

			expect(result.data.fileHash).toHaveLength(64);
		});

		it("should propagate declared metadata fields onto the desired state", async ({
			expect,
		}) => {
			expect.assertions(3);

			const bytes = new Uint8Array([0x3c, 0x72, 0x6f, 0x62]);
			const result = await placeKind.normalize(
				{
					key: asResourceKey("start-place"),
					description: "Lobby description.",
					displayName: "Start Place",
					filePath: "places/start.rbxl",
					kind: "place",
					placeId: asRobloxAssetId("4711"),
					serverSize: 50,
				},
				{ readFile: async () => bytes },
			);

			assert(result.success);

			expect(result.data.displayName).toBe("Start Place");
			expect(result.data.description).toBe("Lobby description.");
			expect(result.data.serverSize).toBe(50);
		});

		it("should leave fileHash undefined and read no file for a config-only place", async ({
			expect,
		}) => {
			expect.assertions(2);

			const result = await placeKind.normalize(
				{
					key: asResourceKey("start-place"),
					description: undefined,
					displayName: "Start Place",
					filePath: undefined,
					kind: "place",
					placeId: asRobloxAssetId("4711"),
					serverSize: 50,
				},
				{
					readFile: async () => {
						throw new Error("readFile must not run for a config-only place");
					},
				},
			);

			assert(result.success);

			expect(result.data.fileHash).toBeUndefined();
			expect(result.data.filePath).toBeUndefined();
		});

		it("should surface a fileReadFailed error when readFile rejects", async ({ expect }) => {
			expect.assertions(1);

			const result = await placeKind.normalize(
				{
					key: asResourceKey("start-place"),
					description: undefined,
					displayName: undefined,
					filePath: "places/start.rbxl",
					kind: "place",
					placeId: asRobloxAssetId("4711"),
					serverSize: undefined,
				},
				{
					readFile: async () => {
						throw new Error("ENOENT");
					},
				},
			);

			assert(!result.success);

			expect(result.err).toStrictEqual({
				key: asResourceKey("start-place"),
				filePath: "places/start.rbxl",
				kind: "fileReadFailed",
				reason: "ENOENT",
			});
		});

		it("should surface a fileReadFailed error when the icon file cannot be read", async ({
			expect,
		}) => {
			expect.assertions(1);

			const result = await placeKind.normalize(
				{
					key: asResourceKey("start-place"),
					description: undefined,
					displayName: undefined,
					filePath: "places/start.rbxl",
					icon: { "en-us": "assets/start.png" },
					kind: "place",
					placeId: asRobloxAssetId("4711"),
					serverSize: undefined,
				},
				{
					readFile: vi
						.fn<(path: string) => Promise<Uint8Array>>()
						.mockResolvedValueOnce(new Uint8Array([1]))
						.mockRejectedValueOnce(new Error("ENOENT")),
				},
			);

			assert(!result.success);

			expect(result.err).toStrictEqual({
				key: asResourceKey("start-place"),
				filePath: "assets/start.png",
				kind: "fileReadFailed",
				reason: "ENOENT",
			});
		});

		it("should carry the template place of a provisioned place into Desired state", async ({
			expect,
		}) => {
			expect.assertions(2);

			const result = await placeKind.normalize(
				{
					key: asResourceKey("start-place"),
					description: undefined,
					displayName: undefined,
					filePath: undefined,
					kind: "place",
					serverSize: undefined,
					templatePlaceId: asRobloxAssetId("95206881"),
				},
				{ readFile: async () => new Uint8Array() },
			);

			assert(result.success);

			expect(result.data.templatePlaceId).toBe("95206881");
			expect(result.data).not.toHaveProperty("placeId");
		});
	});

	describe("fieldsEqual", () => {
		it("should return true when every managed field matches", ({ expect }) => {
			expect.assertions(1);

			expect(placeKind.fieldsEqual(placeDesired(), placeCurrent())).toBeTrue();
		});

		it.for<[label: string, currentOverrides: Partial<ResourceCurrentStatePlace>]>([
			["fileHash", { fileHash: ALT_HASH }],
			["filePath", { filePath: "places/renamed.rbxl" }],
			["placeId", { placeId: asRobloxAssetId("9999") }],
		])("should return false when %s differs", ([, overrides], { expect }) => {
			expect.assertions(1);

			expect(placeKind.fieldsEqual(placeDesired(), placeCurrent(overrides))).toBeFalse();
		});

		it.for<
			[
				label: string,
				desiredOverrides: Partial<PlaceDesiredStateOnly>,
				currentOverrides: Partial<ResourceCurrentStatePlace>,
			]
		>([
			["displayName", { displayName: "New Name" }, { displayName: "Old Name" }],
			["description", { description: "New body." }, { description: "Old body." }],
			["serverSize", { serverSize: 25 }, { serverSize: 50 }],
		])(
			"should return false when desired declares a different %s than current",
			([, desiredOverrides, currentOverrides], { expect }) => {
				expect.assertions(1);

				expect(
					placeKind.fieldsEqual(
						placeDesired(desiredOverrides),
						placeCurrent(currentOverrides),
					),
				).toBeFalse();
			},
		);

		it.for<[label: string, currentOverrides: Partial<ResourceCurrentStatePlace>]>([
			["displayName", { displayName: "Server Owned" }],
			["description", { description: "Server owned body." }],
			["serverSize", { serverSize: 100 }],
		])(
			"should return true when desired leaves %s unmanaged but current carries a value",
			([, currentOverrides], { expect }) => {
				expect.assertions(1);

				expect(
					placeKind.fieldsEqual(placeDesired(), placeCurrent(currentOverrides)),
				).toBeTrue();
			},
		);

		it.for<
			[
				label: string,
				overrides: Partial<PlaceDesiredStateOnly> & Partial<ResourceCurrentStatePlace>,
			]
		>([
			["displayName", { displayName: "Lobby" }],
			["description", { description: "Lobby body." }],
			["serverSize", { serverSize: 50 }],
		])(
			"should return true when desired declares %s and current carries the same value",
			([, overrides], { expect }) => {
				expect.assertions(1);

				expect(
					placeKind.fieldsEqual(placeDesired(overrides), placeCurrent(overrides)),
				).toBeTrue();
			},
		);

		it("should return true when a config-only place matches its recorded state", ({
			expect,
		}) => {
			expect.assertions(1);

			const configOnly = { fileHash: undefined, filePath: undefined };

			expect(
				placeKind.fieldsEqual(placeDesired(configOnly), placeCurrent(configOnly)),
			).toBeTrue();
		});

		it("should return false when a place drops the filePath it was published with", ({
			expect,
		}) => {
			expect.assertions(1);

			expect(
				placeKind.fieldsEqual(
					placeDesired({ fileHash: undefined, filePath: undefined }),
					placeCurrent(),
				),
			).toBeFalse();
		});
	});

	describe("changedFieldsBetween", () => {
		it("should return an empty list when every managed field matches", ({ expect }) => {
			expect.assertions(1);

			expect(placeKind.changedFieldsBetween(placeDesired(), placeCurrent())).toStrictEqual(
				[],
			);
		});

		it.for<[field: string, currentOverrides: Partial<ResourceCurrentStatePlace>]>([
			["fileHash", { fileHash: ALT_HASH }],
			["filePath", { filePath: "places/renamed.rbxl" }],
			["placeId", { placeId: asRobloxAssetId("9999") }],
		])(
			"should return [%s] when only the identity field %s differs",
			([field, overrides], { expect }) => {
				expect.assertions(1);

				expect(
					placeKind.changedFieldsBetween(placeDesired(), placeCurrent(overrides)),
				).toStrictEqual([field]);
			},
		);

		it.for<
			[
				field: string,
				desiredOverrides: Partial<PlaceDesiredStateOnly>,
				currentOverrides: Partial<ResourceCurrentStatePlace>,
			]
		>([
			["displayName", { displayName: "Lobby v2" }, { displayName: "Lobby" }],
			["description", { description: "New body." }, { description: "Old body." }],
			["serverSize", { serverSize: 25 }, { serverSize: 50 }],
		])(
			"should return [%s] when desired declares a different %s than current",
			([field, desiredOverrides, currentOverrides], { expect }) => {
				expect.assertions(1);

				expect(
					placeKind.changedFieldsBetween(
						placeDesired(desiredOverrides),
						placeCurrent(currentOverrides),
					),
				).toStrictEqual([field]);
			},
		);

		it.for<[field: string, currentOverrides: Partial<ResourceCurrentStatePlace>]>([
			["displayName", { displayName: "Server Owned" }],
			["description", { description: "Server owned body." }],
			["serverSize", { serverSize: 100 }],
		])(
			"should return an empty list when desired leaves %s unmanaged but current carries a value",
			([, currentOverrides], { expect }) => {
				expect.assertions(1);

				expect(
					placeKind.changedFieldsBetween(placeDesired(), placeCurrent(currentOverrides)),
				).toStrictEqual([]);
			},
		);

		it("should return every changed field in declaration order when many differ", ({
			expect,
		}) => {
			expect.assertions(1);

			expect(
				placeKind.changedFieldsBetween(
					placeDesired({
						description: "New body.",
						displayName: "New",
						fileHash: ALT_HASH,
					}),
					placeCurrent({ description: "Old body.", displayName: "Old" }),
				),
			).toStrictEqual(["fileHash", "displayName", "description"]);
		});

		it("should name icon when the declared icon file differs from the recorded one", ({
			expect,
		}) => {
			expect.assertions(1);

			const icon = { "en-us": "assets/lobby.png" };

			expect(
				placeKind.changedFieldsBetween(
					placeDesired({ icon, iconFileHashes: { "en-us": ALT_HASH } }),
					placeCurrent({ icon }),
				),
			).toStrictEqual(["icon"]);
		});
	});

	describe(changedPlaceMetadata, () => {
		it("should include every declared metadata field when no current state is given", ({
			expect,
		}) => {
			expect.assertions(1);

			expect(
				changedPlaceMetadata(
					placeDesired({ description: "Body.", displayName: "Lobby", serverSize: 25 }),
				),
			).toStrictEqual({ description: "Body.", displayName: "Lobby", serverSize: 25 });
		});

		it("should return an empty object when no metadata is declared on create", ({ expect }) => {
			expect.assertions(1);

			expect(changedPlaceMetadata(placeDesired())).toStrictEqual({});
		});

		it("should keep only metadata whose declared value differs from current", ({ expect }) => {
			expect.assertions(1);

			expect(
				changedPlaceMetadata(
					placeDesired({
						description: "New body.",
						displayName: "Lobby",
						serverSize: 25,
					}),
					placeCurrent({
						description: "Old body.",
						displayName: "Lobby",
						serverSize: 25,
					}),
				),
			).toStrictEqual({ description: "New body." });
		});
	});
});

type ResourceCurrentStatePlace = Parameters<typeof placeKind.fieldsEqual>[1];
type PlaceDesiredStateOnly = Parameters<typeof placeKind.fieldsEqual>[0];
