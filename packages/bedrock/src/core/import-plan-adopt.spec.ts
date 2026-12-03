import { describe, it } from "vitest";

import { asRobloxAssetId } from "../types/ids.ts";
import { planImport } from "./import-plan.ts";
import type { LiveSnapshot, ResourceLiveState } from "./live-state.ts";
import { none } from "./none.ts";
import type { Config } from "./schema.ts";

const UNIVERSE = asRobloxAssetId("1");
const LOBBY = asRobloxAssetId("11");
const ARENA = asRobloxAssetId("12");

const CONFIG: Config = {
	environments: { dev: { label: "dev" }, production: { label: "prod" } },
	universe: { universeId: "1" },
};

const LINK = { title: "Join us", uri: "https://discord.gg/example" };

function liveUniverse(
	overrides: Partial<ResourceLiveState<"universe">> = {},
): ResourceLiveState<"universe"> {
	return {
		consoleEnabled: true,
		desktopEnabled: true,
		discordSocialLink: LINK,
		displayName: "[DEV] Arena Wars",
		kind: "universe",
		mobileEnabled: false,
		outputs: { iconAssetIds: { "en-us": asRobloxAssetId("900") }, rootPlaceId: LOBBY },
		privateServerPriceRobux: 50,
		tabletEnabled: true,
		visibility: "public",
		voiceChatEnabled: false,
		vrEnabled: false,
		...overrides,
	};
}

function livePlace(
	displayName: string,
	overrides: Partial<ResourceLiveState<"place">> = {},
): ResourceLiveState<"place"> {
	return {
		description: "A place.",
		displayName,
		kind: "place",
		outputs: { iconAssetIds: { "en-us": asRobloxAssetId("901") } },
		serverSize: 30,
		...overrides,
	};
}

function snapshot(
	universe: ResourceLiveState<"universe"> = liveUniverse(),
	places: ReadonlyArray<readonly [string, ResourceLiveState<"place">]> = [],
): LiveSnapshot {
	return {
		place: new Map(places.map(([id, live]) => [asRobloxAssetId(id), live] as const)),
		universe: new Map([[UNIVERSE, universe]]),
	};
}

const DECLARED_PLACES: Config = {
	...CONFIG,
	environments: {
		dev: { label: "dev", places: { arena: { placeId: ARENA }, lobby: { placeId: LOBBY } } },
		production: {
			label: "prod",
			places: { arena: { placeId: "22" }, lobby: { placeId: "21" } },
		},
	},
	places: { arena: { serverSize: 10 }, lobby: { displayName: "Lobby" } },
};

const ROOT_ICON: Config = {
	...CONFIG,
	universe: { icon: { "en-us": "assets/icon.png" }, universeId: "1" },
};

describe("planImport adopt", () => {
	describe("universe", () => {
		it("should write each omitted universe field from Live state to the root universe block", ({
			expect,
		}) => {
			expect.assertions(2);

			const plan = planImport({
				adopt: [{ kind: "universe", robloxId: UNIVERSE }],
				config: CONFIG,
				environment: "dev",
				live: snapshot(),
			});

			expect(plan.edits).toStrictEqual([
				{
					collection: "universe",
					fields: {
						consoleEnabled: true,
						desktopEnabled: true,
						discordSocialLink: LINK,
						displayName: "Arena Wars",
						icon: { "en-us": ".bedrock/assets/universe.png" },
						mobileEnabled: false,
						privateServerPriceRobux: 50,
						tabletEnabled: true,
						visibility: "public",
						voiceChatEnabled: false,
						vrEnabled: false,
					},
					kind: "addFields",
				},
			]);
			expect(plan.refused).toBeEmpty();
		});

		it("should leave a declared field unchanged and report it as declared", ({ expect }) => {
			expect.assertions(2);

			const plan = planImport({
				adopt: [{ kind: "universe", robloxId: UNIVERSE }],
				config: {
					...CONFIG,
					environments: { dev: { label: "dev", universe: { vrEnabled: true } } },
					universe: { consoleEnabled: false, displayName: "Mine", universeId: "1" },
				},
				environment: "dev",
				live: snapshot(),
			});

			expect(plan.edits[0]).not.toHaveProperty("fields.displayName");
			expect(plan.adopted[0]!.fields).toIncludeAllPartialMembers([
				{ field: "displayName", status: "declared" },
				{ field: "consoleEnabled", status: "declared" },
				{ field: "vrEnabled", status: "declared" },
				{ field: "desktopEnabled", status: "adopt", value: true },
			]);
		});

		it("should write nothing for a field with no live value and report it", ({ expect }) => {
			expect.assertions(2);

			const plan = planImport({
				adopt: [{ kind: "universe", robloxId: UNIVERSE }],
				config: CONFIG,
				environment: "dev",
				live: snapshot(
					liveUniverse({
						discordSocialLink: undefined,
						outputs: { rootPlaceId: LOBBY },
						privateServerPriceRobux: undefined,
					}),
				),
			});

			expect(plan.edits[0]).not.toHaveProperty("fields.discordSocialLink");
			expect(plan.adopted[0]!.fields).toIncludeAllMembers([
				{ field: "discordSocialLink", status: "noLiveValue" },
				{ field: "privateServerPriceRobux", status: "noLiveValue" },
				{ field: "twitterSocialLink", status: "noLiveValue" },
				{ field: "icon", status: "noLiveValue" },
			]);
		});

		it("should report no live value, not a placeholder, for a redacted universe with no live icon", ({
			expect,
		}) => {
			expect.assertions(1);

			const plan = planImport({
				adopt: [{ kind: "universe", robloxId: UNIVERSE }],
				config: { ...CONFIG, environments: { dev: { label: "dev", redacted: true } } },
				environment: "dev",
				live: snapshot(liveUniverse({ outputs: { rootPlaceId: LOBBY } })),
			});

			expect(plan.adopted[0]!.fields.at(-1)).toStrictEqual({
				field: "icon",
				status: "noLiveValue",
			});
		});

		it("should write every social link the config omits from Live state", ({ expect }) => {
			expect.assertions(1);

			const links = {
				discordSocialLink: { title: "Discord", uri: "https://discord.gg/a" },
				facebookSocialLink: { title: "Facebook", uri: "https://facebook.com/a" },
				guildedSocialLink: { title: "Guilded", uri: "https://guilded.gg/a" },
				robloxGroupSocialLink: {
					title: "Group",
					uri: "https://www.roblox.com/communities/1/a",
				},
				twitchSocialLink: { title: "Twitch", uri: "https://twitch.tv/a" },
				twitterSocialLink: { title: "Twitter", uri: "https://x.com/a" },
				youtubeSocialLink: { title: "YouTube", uri: "https://youtube.com/@a" },
			};
			const plan = planImport({
				adopt: [{ kind: "universe", robloxId: UNIVERSE }],
				config: CONFIG,
				environment: "dev",
				live: snapshot(liveUniverse(links)),
			});

			expect(plan.edits[0]).toMatchObject({ fields: links });
		});

		it("should skip and report a visibility Roblox reports as unspecified", ({ expect }) => {
			expect.assertions(2);

			const { visibility: _unspecified, ...live } = liveUniverse();
			const plan = planImport({
				adopt: [{ kind: "universe", robloxId: UNIVERSE }],
				config: CONFIG,
				environment: "dev",
				live: snapshot(live),
			});

			expect(plan.edits[0]).not.toHaveProperty("fields.visibility");
			expect(plan.adopted[0]!.fields).toContainEqual({
				field: "visibility",
				status: "unspecified",
			});
		});

		it("should refuse a display name equal to the redaction placeholder and mark the universe redacted", ({
			expect,
		}) => {
			expect.assertions(3);

			const plan = planImport({
				adopt: [{ kind: "universe", robloxId: UNIVERSE }],
				config: {
					...CONFIG,
					environments: { dev: { redacted: { displayName: "Hidden" } } },
				},
				environment: "dev",
				live: snapshot(liveUniverse({ displayName: "Hidden" })),
			});

			expect(plan.edits[0]).not.toHaveProperty("fields.displayName");
			expect(plan.adopted[0]!.fields).toContainEqual({
				field: "displayName",
				status: "placeholder",
			});
			expect(plan.adopted[0]!.redacted).toBeTrue();
		});

		it("should keep a real name, strip only display names and keep a declared visibility", ({
			expect,
		}) => {
			expect.assertions(2);

			const { visibility: _unspecified, ...live } = liveUniverse({
				displayName: "[DEV] Real",
			});
			const plan = planImport({
				adopt: [
					{ kind: "universe", robloxId: UNIVERSE },
					{ kind: "place", robloxId: ARENA },
				],
				config: {
					...DECLARED_PLACES,
					environments: {
						...DECLARED_PLACES.environments,
						dev: {
							...DECLARED_PLACES.environments["dev"],
							redacted: { displayName: "Hidden" },
						},
					},
					universe: { universeId: "1", visibility: "private" },
				},
				environment: "dev",
				live: snapshot(live, [
					["12", livePlace("[DEV] Arena", { description: "[DEV] Testing only." })],
				]),
			});

			expect(plan.adopted[0]!.fields.slice(0, 2)).toStrictEqual([
				{ field: "displayName", status: "adopt", value: "Real" },
				{ field: "visibility", status: "declared" },
			]);
			expect(plan.adopted[1]!.fields[1]).toStrictEqual({
				field: "description",
				status: "adopt",
				value: "[DEV] Testing only.",
			});
		});

		it("should list the universe as adoptable, and refuse a universe that is not live", ({
			expect,
		}) => {
			expect.assertions(3);

			const plan = planImport({
				adopt: [{ kind: "universe", robloxId: asRobloxAssetId("2") }],
				config: CONFIG,
				environment: "dev",
				live: snapshot(),
			});
			const wrongKind = planImport({
				adopt: [{ kind: "universe", robloxId: ARENA }],
				config: DECLARED_PLACES,
				environment: "dev",
				live: snapshot(liveUniverse(), [["12", livePlace("Arena")]]),
			});

			expect(wrongKind.refused).toMatchObject([{ reason: "notLive" }]);

			expect(plan.adoptable).toMatchObject([
				{
					key: "universe",
					name: "[DEV] Arena Wars",
					icon: { assetId: "900", path: ".bedrock/assets/universe.png" },
					kind: "universe",
					robloxId: UNIVERSE,
				},
			]);
			expect(plan.refused).toStrictEqual([
				{
					kind: "universe",
					message: 'universe 2 is not the live universe of "dev".',
					reason: "notLive",
					robloxId: "2",
				},
			]);
		});

		it("should write nothing when every field is declared or has no live value", ({
			expect,
		}) => {
			expect.assertions(2);

			const plan = planImport({
				adopt: [{ kind: "universe", robloxId: UNIVERSE }],
				config: CONFIG,
				environment: "dev",
				live: snapshot({ kind: "universe", outputs: {} }),
			});

			expect(plan.edits).toBeEmpty();
			expect(plan.adopted[0]!.name).toBe("");
		});
	});

	describe("icons", () => {
		it("should write an Environment overlay icon when the root declares one", ({ expect }) => {
			expect.assertions(2);

			const plan = planImport({
				adopt: [{ kind: "universe", robloxId: UNIVERSE }],
				config: ROOT_ICON,
				environment: "dev",
				live: snapshot(),
			});

			expect(plan.adoptable[0]!.icon).toStrictEqual({
				assetId: "900",
				compareWith: "assets/icon.png",
				path: ".bedrock/assets/dev/universe.png",
			});
			expect(plan.edits).toContainEqual({
				collection: "universe",
				environment: "dev",
				fields: { icon: { "en-us": ".bedrock/assets/dev/universe.png" } },
				kind: "addFields",
			});
		});

		it.for([
			["same", "sameIcon"],
			["notDownloaded", "notDownloaded"],
		] as const)("should write no icon when the icon is %s", ([icon, status], { expect }) => {
			expect.assertions(3);

			const plan = planImport({
				adopt: [{ icon, kind: "universe", robloxId: UNIVERSE }],
				config: ROOT_ICON,
				environment: "dev",
				live: snapshot(),
			});

			expect(plan.edits.filter((edit) => "environment" in edit)).toBeEmpty();
			expect(plan.adopted[0]!.fields).toContainEqual({ field: "icon", status });
			expect(plan.adopted[0]!.fields[0]).toStrictEqual({
				field: "displayName",
				status: "adopt",
				value: "Arena Wars",
			});
		});

		it("should write the icon the download wrote, and keep an icon field it does not adopt", ({
			expect,
		}) => {
			expect.assertions(2);

			const written = planImport({
				adopt: [{ icon: "write", kind: "universe", robloxId: UNIVERSE }],
				config: ROOT_ICON,
				environment: "dev",
				live: snapshot(),
			});
			const declared = planImport({
				adopt: [{ icon: "same", kind: "universe", robloxId: UNIVERSE }],
				config: {
					...ROOT_ICON,
					environments: { dev: { universe: { icon: { "en-us": "dev.png" } } } },
				},
				environment: "dev",
				live: snapshot(),
			});

			expect(written.adopted[0]!.fields.at(-1)).toMatchObject({ status: "adopt" });
			expect(declared.adopted[0]!.fields.at(-1)).toStrictEqual({
				field: "icon",
				status: "declared",
			});
		});

		it("should leave an icon declared on the overlay or set to none unchanged", ({
			expect,
		}) => {
			expect.assertions(2);

			const overlay = planImport({
				adopt: [{ kind: "universe", robloxId: UNIVERSE }],
				config: {
					...ROOT_ICON,
					environments: { dev: { universe: { icon: { "en-us": "dev.png" } } } },
				},
				environment: "dev",
				live: snapshot(),
			});
			const unset = planImport({
				adopt: [{ kind: "universe", robloxId: UNIVERSE }],
				config: { ...CONFIG, universe: { icon: none, universeId: "1" } },
				environment: "dev",
				live: snapshot(),
			});

			expect(overlay.adopted[0]!.fields).toContainEqual({
				field: "icon",
				status: "declared",
			});
			expect(unset.adoptable[0]!.icon).toBeUndefined();
		});
	});

	describe("places", () => {
		it("should list each declared place and write its omitted fields to the root entry", ({
			expect,
		}) => {
			expect.assertions(3);

			const plan = planImport({
				adopt: [{ kind: "place", robloxId: ARENA }],
				config: DECLARED_PLACES,
				environment: "dev",
				live: snapshot(liveUniverse(), [
					["11", livePlace("[DEV] Lobby")],
					["12", livePlace("[DEV] Arena")],
					["13", livePlace("Untracked")],
				]),
			});

			expect(plan.adoptable.map(({ key, kind }) => `${kind}:${key}`)).toStrictEqual([
				"universe:universe",
				"place:arena",
				"place:lobby",
			]);
			expect(plan.edits).toStrictEqual([
				{
					key: "arena",
					collection: "places",
					fields: {
						description: "A place.",
						displayName: "Arena",
						icon: { "en-us": ".bedrock/assets/places/arena.png" },
					},
					kind: "addFields",
				},
			]);
			expect(plan.adopted[0]!.fields).toContainEqual({
				field: "serverSize",
				status: "declared",
			});
		});

		it("should not adopt the start place's icon, which is the experience icon", ({
			expect,
		}) => {
			expect.assertions(2);

			const plan = planImport({
				adopt: [{ kind: "place", robloxId: LOBBY }],
				config: DECLARED_PLACES,
				environment: "dev",
				live: snapshot(liveUniverse(), [["11", livePlace("[DEV] Lobby")]]),
			});

			expect(plan.edits[0]).not.toHaveProperty("fields.icon");
			expect(plan.adopted[0]!.fields).toContainEqual({
				field: "icon",
				status: "startPlaceIcon",
			});
		});

		it.for([
			["has no icon", { outputs: {} }, {}, "noLiveValue"],
			[
				"declares its icon",
				{},
				{ lobby: { displayName: "Lobby", icon: { "en-us": "lobby.png" } } },
				"declared",
			],
		] as const)(
			"should report the start place's icon when it %s",
			([, live, rootPlaces, status], { expect }) => {
				expect.assertions(2);

				const plan = planImport({
					adopt: [{ kind: "place", robloxId: LOBBY }],
					config: {
						...DECLARED_PLACES,
						places: { ...DECLARED_PLACES.places, ...rootPlaces },
					},
					environment: "dev",
					live: snapshot(liveUniverse(), [
						["11", livePlace("[DEV] Lobby", { displayName: undefined, ...live })],
					]),
				});

				expect(plan.adopted[0]!.fields.at(-1)).toStrictEqual({ field: "icon", status });
				expect(plan.adopted[0]!.name).toBe("");
			},
		);

		it("should write an overlay icon under the Environment's folder when the root declares one", ({
			expect,
		}) => {
			expect.assertions(1);

			const plan = planImport({
				adopt: [{ kind: "place", robloxId: ARENA }],
				config: {
					...DECLARED_PLACES,
					places: { arena: { icon: { "en-us": "arena.png" }, serverSize: 10 } },
				},
				environment: "dev",
				live: snapshot(liveUniverse(), [["12", livePlace("[DEV] Arena")]]),
			});

			expect(plan.edits).toContainEqual({
				key: "arena",
				collection: "places",
				environment: "dev",
				fields: { icon: { "en-us": ".bedrock/assets/dev/places/arena.png" } },
				kind: "addFields",
			});
		});

		it("should refuse a placeholder description and report empty fields as no live value", ({
			expect,
		}) => {
			expect.assertions(1);

			const plan = planImport({
				adopt: [{ kind: "place", robloxId: ARENA }],
				config: {
					...DECLARED_PLACES,
					environments: {
						...DECLARED_PLACES.environments,
						dev: {
							...DECLARED_PLACES.environments["dev"],
							redacted: { description: "Secret." },
						},
					},
				},
				environment: "dev",
				live: snapshot(liveUniverse(), [
					[
						"12",
						livePlace("", {
							description: "Secret.",
							displayName: undefined,
							outputs: {},
							serverSize: undefined,
						}),
					],
				]),
			});

			expect(plan.adopted[0]!.fields).toStrictEqual([
				{ field: "displayName", status: "noLiveValue" },
				{ field: "description", status: "placeholder" },
				{ field: "serverSize", status: "declared" },
				{ field: "icon", status: "noLiveValue" },
			]);
		});

		it("should refuse a placeholder display name behind the Environment prefix", ({
			expect,
		}) => {
			expect.assertions(1);

			const plan = planImport({
				adopt: [{ kind: "place", robloxId: ARENA }],
				config: {
					...DECLARED_PLACES,
					environments: {
						...DECLARED_PLACES.environments,
						dev: {
							...DECLARED_PLACES.environments["dev"],
							redacted: { displayName: "Hidden" },
						},
					},
				},
				environment: "dev",
				live: snapshot(liveUniverse(), [["12", livePlace("[DEV] Hidden")]]),
			});

			expect(plan.adopted[0]!.fields[0]).toStrictEqual({
				field: "displayName",
				status: "placeholder",
			});
		});

		it("should refuse the placeholders of the place's own redaction and keep its icon", ({
			expect,
		}) => {
			expect.assertions(3);

			const plan = planImport({
				adopt: [{ kind: "place", robloxId: ARENA }],
				config: {
					...DECLARED_PLACES,
					environments: {
						...DECLARED_PLACES.environments,
						dev: {
							label: "dev",
							places: {
								arena: { placeId: ARENA, redacted: { displayName: "Masked" } },
								lobby: { placeId: LOBBY },
							},
						},
					},
					places: {
						arena: { redacted: { description: "Hush." }, serverSize: 10 },
						lobby: { displayName: "Lobby" },
					},
				},
				environment: "dev",
				live: snapshot(liveUniverse(), [
					["12", livePlace("[DEV] Masked", { description: "Hush." })],
				]),
			});

			expect(plan.adopted[0]!.fields).toStrictEqual([
				{ field: "displayName", status: "placeholder" },
				{ field: "description", status: "placeholder" },
				{ field: "serverSize", status: "declared" },
				{ field: "icon", status: "placeholder" },
			]);
			expect(plan.adopted[0]!.redacted).toBeTrue();
			expect(plan.edits).toBeEmpty();
		});

		it("should adopt a name equal to the placeholder when the place's overlay turns redaction off", ({
			expect,
		}) => {
			expect.assertions(2);

			const plan = planImport({
				adopt: [{ kind: "place", robloxId: ARENA }],
				config: {
					...DECLARED_PLACES,
					environments: {
						...DECLARED_PLACES.environments,
						dev: {
							label: "dev",
							places: { arena: { placeId: ARENA, redacted: false } },
							redacted: { displayName: "Hidden" },
						},
					},
				},
				environment: "dev",
				live: snapshot(liveUniverse(), [["12", livePlace("[DEV] Hidden")]]),
			});

			expect(plan.adopted[0]!.fields[0]).toStrictEqual({
				field: "displayName",
				status: "adopt",
				value: "Hidden",
			});
			expect(plan.adopted[0]).not.toHaveProperty("redacted");
		});

		it.for([
			["no root entry", {}],
			["a retired root entry", { places: { arena: { retired: "untrack" } } }],
		] as const)(
			"should write the fields of a place with %s to its Environment's overlay",
			([, root], { expect }) => {
				expect.assertions(2);

				const plan = planImport({
					adopt: [{ kind: "place", robloxId: ARENA }],
					config: {
						...CONFIG,
						environments: {
							dev: {
								label: "dev",
								places: { arena: { placeId: ARENA, serverSize: 8 } },
							},
							production: { label: "prod" },
						},
						...root,
					},
					environment: "dev",
					live: snapshot(liveUniverse(), [["12", livePlace("[DEV] Arena")]]),
				});

				expect(plan.edits).toStrictEqual([
					{
						key: "arena",
						collection: "places",
						environment: "dev",
						fields: {
							description: "A place.",
							displayName: "Arena",
							icon: { "en-us": ".bedrock/assets/dev/places/arena.png" },
						},
						kind: "addFields",
					},
				]);
				expect(plan.adopted[0]!.fields[2]).toStrictEqual({
					field: "serverSize",
					status: "declared",
				});
			},
		);

		it("should report no live description, not a placeholder, when redaction sets none", ({
			expect,
		}) => {
			expect.assertions(1);

			const plan = planImport({
				adopt: [{ kind: "place", robloxId: ARENA }],
				config: {
					...DECLARED_PLACES,
					environments: {
						...DECLARED_PLACES.environments,
						dev: { ...DECLARED_PLACES.environments["dev"], redacted: true },
					},
				},
				environment: "dev",
				live: snapshot(liveUniverse(), [
					["12", livePlace("[DEV] Arena", { description: undefined })],
				]),
			});

			expect(plan.adopted[0]!.fields[1]).toStrictEqual({
				field: "description",
				status: "noLiveValue",
			});
		});

		it("should refuse to adopt fields of a place the same import stops tracking", ({
			expect,
		}) => {
			expect.assertions(2);

			const plan = planImport({
				adopt: [{ kind: "place", robloxId: ARENA }],
				config: DECLARED_PLACES,
				environment: "dev",
				live: snapshot(liveUniverse(), [["12", livePlace("[DEV] Arena")]]),
				untrack: [{ kind: "place", robloxId: ARENA }],
			});

			expect(plan.edits).not.toContainEqual(expect.objectContaining({ kind: "addFields" }));
			expect(plan.refused).toStrictEqual([
				{
					kind: "place",
					message: "place 12 is untracked by this import, so it adopts no fields.",
					reason: "untracked",
					robloxId: ARENA,
				},
			]);
		});

		it("should adopt a place when the import stops tracking only other items", ({ expect }) => {
			expect.assertions(2);

			const plan = planImport({
				adopt: [{ kind: "place", robloxId: ARENA }],
				config: DECLARED_PLACES,
				environment: "dev",
				live: snapshot(liveUniverse(), [["12", livePlace("[DEV] Arena")]]),
				untrack: [
					{ kind: "gamePass", robloxId: ARENA },
					{ kind: "place", robloxId: LOBBY },
				],
			});

			expect(plan.refused).toBeEmpty();
			expect(plan.edits).toContainEqual(
				expect.objectContaining({ key: "arena", kind: "addFields" }),
			);
		});

		it("should list no universe when the universe was not read", ({ expect }) => {
			expect.assertions(1);

			const plan = planImport({
				config: DECLARED_PLACES,
				environment: "dev",
				live: { place: new Map([[ARENA, livePlace("Arena")]]) },
			});

			expect(plan.adoptable.map(({ kind }) => kind)).toStrictEqual(["place"]);
		});

		it("should refuse a place the Environment does not declare", ({ expect }) => {
			expect.assertions(1);

			const plan = planImport({
				adopt: [{ kind: "place", robloxId: asRobloxAssetId("13") }],
				config: DECLARED_PLACES,
				environment: "dev",
				live: snapshot(liveUniverse(), [["13", livePlace("Untracked")]]),
			});

			expect(plan.refused).toStrictEqual([
				{
					kind: "place",
					message: 'place 13 is not a live place that "dev" declares.',
					reason: "notLive",
					robloxId: "13",
				},
			]);
		});
	});
});
