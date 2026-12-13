import { assert, describe, it } from "vitest";

import type { SocialLinkField } from "../resources.ts";
import { foldUniverse } from "./fold-universe.ts";
import type { MantleResource } from "./types.ts";

function experience(outputs: unknown): MantleResource {
	return {
		key: "singleton",
		dependencies: [],
		inputs: { groupId: undefined },
		kind: "experience",
		outputs,
	};
}

const DEFAULT_EXPERIENCE_OUTPUTS = { assetId: 1, startPlaceId: 2 };

type DeviceFlag = "consoleEnabled" | "desktopEnabled" | "mobileEnabled" | "tabletEnabled";

function experienceConfig(inputs: unknown): MantleResource {
	return {
		key: "singleton",
		dependencies: [],
		inputs,
		kind: "experienceConfiguration",
		outputs: undefined,
	};
}

function spatialVoice(inputs: unknown): MantleResource {
	return {
		key: "singleton",
		dependencies: [],
		inputs,
		kind: "spatialVoice",
		outputs: undefined,
	};
}

function experienceActivation(inputs: unknown): MantleResource {
	return {
		key: "singleton",
		dependencies: [],
		inputs,
		kind: "experienceActivation",
		outputs: undefined,
	};
}

function socialLink(domain: string, inputs: unknown): MantleResource {
	return {
		key: domain,
		dependencies: [],
		inputs,
		kind: "socialLink",
		outputs: { assetId: 1234567890 },
	};
}

function place(key: string, inputs: unknown): MantleResource {
	return {
		key,
		dependencies: [],
		inputs,
		kind: "place",
		outputs: { assetId: 17613681043 },
	};
}

function placeConfig(key: string, inputs: unknown): MantleResource {
	return {
		key,
		dependencies: [],
		inputs,
		kind: "placeConfiguration",
		outputs: undefined,
	};
}

describe(foldUniverse, () => {
	it("should map experience.outputs.assetId to universe.universeId", ({ expect }) => {
		expect.assertions(1);

		const result = foldUniverse([
			experience({ assetId: 6031475575, startPlaceId: 17613681043 }),
		]);

		assert(result !== undefined);

		expect(result.entry).toStrictEqual({ universeId: "6031475575" });
	});

	it("should map experience.outputs.startPlaceId to outputs.rootPlaceId", ({ expect }) => {
		expect.assertions(1);

		const result = foldUniverse([
			experience({ assetId: 6031475575, startPlaceId: 17613681043 }),
		]);

		assert(result !== undefined);

		expect(result.outputs).toStrictEqual({ rootPlaceId: "17613681043" });
	});

	it("should accept string-formatted ids in experience outputs", ({ expect }) => {
		expect.assertions(2);

		const result = foldUniverse([
			experience({ assetId: "6031475575", startPlaceId: "17613681043" }),
		]);

		assert(result !== undefined);

		expect(result.entry.universeId).toBe("6031475575");
		expect(result.outputs.rootPlaceId).toBe("17613681043");
	});

	it("should emit no warnings when only the experience resource is present", ({ expect }) => {
		expect.assertions(1);

		const result = foldUniverse([
			experience({ assetId: 6031475575, startPlaceId: 17613681043 }),
		]);

		assert(result !== undefined);

		expect(result.warnings).toStrictEqual([]);
	});

	it("should return undefined when no experience resource is present", ({ expect }) => {
		expect.assertions(1);

		const result = foldUniverse([
			{
				key: "singleton",
				dependencies: [],
				inputs: { filePath: "icon.png" },
				kind: "experienceIcon",
				outputs: undefined,
			},
		]);

		expect(result).toBeUndefined();
	});

	it("should return undefined when experience outputs is not an object", ({ expect }) => {
		expect.assertions(1);

		const result = foldUniverse([experience(undefined)]);

		expect(result).toBeUndefined();
	});

	it("should return undefined when experience outputs is null", ({ expect }) => {
		expect.assertions(1);

		// eslint-disable-next-line unicorn/no-null -- exercising the null branch of the defensive guard
		const result = foldUniverse([experience(null)]);

		expect(result).toBeUndefined();
	});

	it("should return undefined when experience outputs is an array", ({ expect }) => {
		expect.assertions(1);

		const result = foldUniverse([experience([])]);

		expect(result).toBeUndefined();
	});

	it("should return undefined when experience outputs lacks assetId or startPlaceId", ({
		expect,
	}) => {
		expect.assertions(2);

		expect(foldUniverse([experience({ startPlaceId: 1 })])).toBeUndefined();
		expect(foldUniverse([experience({ assetId: 1 })])).toBeUndefined();
	});

	it("should return undefined when experience outputs has non-integer ids", ({ expect }) => {
		expect.assertions(2);

		expect(foldUniverse([experience({ assetId: 1.5, startPlaceId: 2 })])).toBeUndefined();
		expect(
			foldUniverse([experience({ assetId: { nested: 1 }, startPlaceId: 2 })]),
		).toBeUndefined();
	});

	describe("playableDevices fold", () => {
		it.for<[label: string, device: string, flag: DeviceFlag]>([
			["desktop", "Computer", "desktopEnabled"],
			["console", "Console", "consoleEnabled"],
			["mobile", "Phone", "mobileEnabled"],
			["tablet", "Tablet", "tabletEnabled"],
		])("should fold the %s device into its enabled flag", ([, device, flag], { expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ playableDevices: [device] }),
			]);

			assert(result !== undefined);

			expect(result.entry[flag]).toBeTrue();
			expect(result.entry).toStrictEqual({ [flag]: true, universeId: "1" });
		});

		it("should fold every known device into its enabled flag for the full list", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({
					playableDevices: ["Computer", "Console", "Phone", "Tablet"],
				}),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({
				consoleEnabled: true,
				desktopEnabled: true,
				mobileEnabled: true,
				tabletEnabled: true,
				universeId: "1",
			});
		});

		it("should leave other device flags omitted for a subset list", ({ expect }) => {
			expect.assertions(3);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ playableDevices: ["Computer"] }),
			]);

			assert(result !== undefined);

			expect(result.entry.desktopEnabled).toBeTrue();
			expect(result.entry.consoleEnabled).toBeNil();
			expect(result.entry.mobileEnabled).toBeNil();
		});

		it("should emit one interpretive warning per matched device flag", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ playableDevices: ["Computer", "Console"] }),
			]);

			assert(result !== undefined);

			expect(result.warnings).toHaveLength(2);
			expect(result.warnings).toIncludeAllPartialMembers([
				{
					bedrockPath: "universe.desktopEnabled",
					kind: "interpretive",
					mantlePath: "experienceConfiguration_singleton.playableDevices",
					rule: "list-to-flag",
				},
				{
					bedrockPath: "universe.consoleEnabled",
					kind: "interpretive",
					mantlePath: "experienceConfiguration_singleton.playableDevices",
					rule: "list-to-flag",
				},
			]);
		});

		it("should emit a blocked warning for an unknown device string", ({ expect }) => {
			expect.assertions(3);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ playableDevices: ["Toaster"] }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toHaveLength(1);

			const [warning] = result.warnings;
			assert(warning !== undefined);
			assert(warning.kind === "blocked");

			expect(warning).toStrictEqual({
				kind: "blocked",
				mantlePath: "experienceConfiguration_singleton.playableDevices",
				reason: "Unknown playableDevices value: Toaster",
			});
		});

		it("should emit a blocked warning for a non-string entry in playableDevices", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ playableDevices: [42] }),
			]);

			assert(result !== undefined);

			expect(result.warnings).toHaveLength(1);

			const [warning] = result.warnings;
			assert(warning !== undefined);
			assert(warning.kind === "blocked");

			expect(warning.reason).toMatch(/Unknown playableDevices value/);
		});

		it("should fold known devices and warn on unknowns in a mixed list", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({
					playableDevices: ["Computer", "Toaster", "Tablet"],
				}),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({
				desktopEnabled: true,
				tabletEnabled: true,
				universeId: "1",
			});
			expect(result.warnings).toHaveLength(3);
		});

		it("should leave the entry untouched when no experienceConfiguration is present", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([experience(DEFAULT_EXPERIENCE_OUTPUTS)]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should ignore an experienceConfiguration whose inputs is not an object", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig("not-an-object"),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should ignore an experienceConfiguration whose playableDevices is not an array", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ playableDevices: "Computer" }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should ignore an experienceConfiguration with no playableDevices field", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ allowPrivateServers: undefined }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should produce no warnings when playableDevices is an empty array", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ playableDevices: [] }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});
	});

	describe("privateServerPrice fold", () => {
		it.for<[label: string, price: number]>([
			["a non-zero price", 25],
			["a zero price", 0],
		])("should fold %s into privateServerPriceRobux", ([, price], { expect }) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({
					allowPrivateServers: true,
					privateServerPrice: price,
				}),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({
				privateServerPriceRobux: price,
				universeId: "1",
			});
		});

		it("should emit one interpretive warning when private servers are priced", ({ expect }) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({
					allowPrivateServers: true,
					privateServerPrice: 50,
				}),
			]);

			assert(result !== undefined);

			expect(result.warnings).toStrictEqual([
				{
					bedrockPath: "universe.privateServerPriceRobux",
					kind: "interpretive",
					mantlePath: "experienceConfiguration_singleton.privateServerPrice",
					rule: "private-servers-priced",
				},
			]);
		});

		it("should omit privateServerPriceRobux when allowPrivateServers is false", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({
					allowPrivateServers: false,
					privateServerPrice: 25,
				}),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
		});

		it("should emit one interpretive omission warning when private servers are disabled", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ allowPrivateServers: false }),
			]);

			assert(result !== undefined);

			expect(result.warnings).toStrictEqual([
				{
					bedrockPath: "universe.privateServerPriceRobux",
					kind: "interpretive",
					mantlePath: "experienceConfiguration_singleton.allowPrivateServers",
					rule: "private-servers-disabled-omitted",
				},
			]);
		});

		it("should leave the entry untouched when allowPrivateServers is true but the price is missing", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ allowPrivateServers: true }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should leave the entry untouched when the price is non-numeric", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({
					allowPrivateServers: true,
					privateServerPrice: "free",
				}),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should leave the entry untouched when allowPrivateServers is missing", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ privateServerPrice: 25 }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});
	});

	describe("voiceChat fold", () => {
		it.for<[label: string, enabled: boolean]>([
			["enabled true", true],
			["enabled false", false],
		])("should fold spatialVoice with %s into voiceChatEnabled", ([, enabled], { expect }) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				spatialVoice({ enabled }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({
				universeId: "1",
				voiceChatEnabled: enabled,
			});
		});

		it("should emit one interpretive warning when voice chat is folded", ({ expect }) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				spatialVoice({ enabled: true }),
			]);

			assert(result !== undefined);

			expect(result.warnings).toStrictEqual([
				{
					bedrockPath: "universe.voiceChatEnabled",
					kind: "interpretive",
					mantlePath: "spatialVoice_singleton.enabled",
					rule: "voice-chat-enabled",
				},
			]);
		});

		it("should leave the entry untouched when no spatialVoice resource is present", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([experience(DEFAULT_EXPERIENCE_OUTPUTS)]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should leave the entry untouched when spatialVoice inputs is not an object", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				spatialVoice("not-an-object"),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should leave the entry untouched when spatialVoice.enabled is non-boolean", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				spatialVoice({ enabled: "yes" }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});
	});

	describe("experienceActivation fold", () => {
		it.for<[label: string, isActive: boolean, visibility: "private" | "public"]>([
			["isActive true", true, "public"],
			["isActive false", false, "private"],
		])(
			"should map %s into visibility without an activation-blocked warning",
			([, isActive, visibility], { expect }) => {
				expect.assertions(2);

				const result = foldUniverse([
					experience(DEFAULT_EXPERIENCE_OUTPUTS),
					experienceActivation({ isActive }),
				]);

				assert(result !== undefined);

				expect(result.entry).toStrictEqual({
					universeId: "1",
					visibility,
				});
				expect(result.warnings).toStrictEqual([]);
			},
		);

		it("should preserve activation while retaining independent access warnings", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceActivation({ isActive: true }),
				experienceConfig({ isFriendsOnly: false }),
			]);

			assert(result !== undefined);

			expect(result.entry).toHaveProperty("visibility", "public");
		});

		it("should leave the entry untouched when experienceActivation is absent", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ isFriendsOnly: false }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(
				result.warnings.filter(
					(warning) => warning.mantlePath === "experienceActivation_singleton.isActive",
				),
			).toStrictEqual([]);
		});

		it("should leave the entry untouched when experienceActivation.isActive is non-boolean", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceActivation({ isActive: "maybe" }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should leave the entry untouched when experienceActivation inputs is not an object", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceActivation("not-an-object"),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});
	});

	describe("socialLink fold", () => {
		it.for<[label: string, domain: string, field: SocialLinkField]>([
			["facebook", "facebook.com", "facebookSocialLink"],
			["twitter", "twitter.com", "twitterSocialLink"],
			["youtube", "youtube.com", "youtubeSocialLink"],
			["twitch", "twitch.tv", "twitchSocialLink"],
			["discord", "discord.gg", "discordSocialLink"],
			["roblox group via roblox.com", "roblox.com", "robloxGroupSocialLink"],
			["roblox group via www.roblox.com", "www.roblox.com", "robloxGroupSocialLink"],
			["guilded", "guilded.gg", "guildedSocialLink"],
		])(
			"should fold the %s domain into the matching universe field",
			([, domain, field], { expect }) => {
				expect.assertions(1);

				const result = foldUniverse([
					experience(DEFAULT_EXPERIENCE_OUTPUTS),
					socialLink(domain, {
						linkType: "Discord",
						title: "Join us",
						url: `https://${domain}/example`,
					}),
				]);

				assert(result !== undefined);

				expect(result.entry).toStrictEqual({
					[field]: { title: "Join us", uri: `https://${domain}/example` },
					universeId: "1",
				});
			},
		);

		it("should rename mantle 'url' onto bedrock 'uri' on the SocialLink", ({ expect }) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				socialLink("discord.gg", {
					linkType: "Discord",
					title: "Join our Discord",
					url: "https://discord.gg/example",
				}),
			]);

			assert(result !== undefined);

			expect(result.entry.discordSocialLink).toStrictEqual({
				title: "Join our Discord",
				uri: "https://discord.gg/example",
			});
		});

		it("should emit one interpretive warning per matched social link", ({ expect }) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				socialLink("discord.gg", {
					linkType: "Discord",
					title: "Join our Discord",
					url: "https://discord.gg/example",
				}),
			]);

			assert(result !== undefined);

			expect(result.warnings).toStrictEqual([
				{
					bedrockPath: "universe.discordSocialLink",
					kind: "interpretive",
					mantlePath: "socialLink_discord.gg",
					rule: "domain-to-field",
				},
			]);
		});

		it("should drop unknown-domain socialLink resources and emit blocked", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				socialLink("tiktok.com", {
					linkType: "TikTok",
					title: "Follow us",
					url: "https://tiktok.com/example",
				}),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([
				{
					kind: "blocked",
					mantlePath: "socialLink_tiktok.com",
					reason: "Unknown socialLink domain: tiktok.com",
				},
			]);
		});

		it("should fold multiple known-domain socialLink resources into distinct fields", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				socialLink("discord.gg", {
					linkType: "Discord",
					title: "Discord",
					url: "https://discord.gg/a",
				}),
				socialLink("twitter.com", {
					linkType: "Twitter",
					title: "Twitter",
					url: "https://twitter.com/a",
				}),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({
				discordSocialLink: { title: "Discord", uri: "https://discord.gg/a" },
				twitterSocialLink: { title: "Twitter", uri: "https://twitter.com/a" },
				universeId: "1",
			});
		});

		it("should drop a socialLink resource whose title or url is non-string", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				socialLink("discord.gg", { linkType: "Discord", title: 1, url: "https://x" }),
				socialLink("twitter.com", { linkType: "Twitter", title: "x", url: 2 }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should drop a socialLink resource whose inputs is not an object", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				socialLink("discord.gg", "not-an-object"),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should leave the entry untouched when no socialLink resources are present", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([experience(DEFAULT_EXPERIENCE_OUTPUTS)]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should let the later resource win when two domains map to the same universe field", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				socialLink("roblox.com", {
					linkType: "RobloxGroup",
					title: "Bare",
					url: "https://roblox.com/group/1",
				}),
				socialLink("www.roblox.com", {
					linkType: "RobloxGroup",
					title: "WWW",
					url: "https://www.roblox.com/group/1",
				}),
			]);

			assert(result !== undefined);

			expect(result.entry.robloxGroupSocialLink).toStrictEqual({
				title: "WWW",
				uri: "https://www.roblox.com/group/1",
			});
			expect(
				result.warnings
					.filter((warning) => warning.kind === "interpretive")
					.filter((warning) => warning.bedrockPath === "universe.robloxGroupSocialLink"),
			).toHaveLength(2);
		});
	});

	describe("displayName cross-fold", () => {
		it("should fold the start place's placeConfiguration.name into universe.displayName", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				place("start", { isStart: true }),
				placeConfig("start", { name: "My Place" }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({
				displayName: "My Place",
				universeId: "1",
			});
		});

		it("should emit one interpretive warning for the displayName mapping", ({ expect }) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				place("start", { isStart: true }),
				placeConfig("start", { name: "My Place" }),
			]);

			assert(result !== undefined);

			expect(result.warnings).toStrictEqual([
				{
					bedrockPath: "universe.displayName",
					kind: "interpretive",
					mantlePath: "placeConfiguration_start.name",
					rule: "start-place-name-to-display-name",
				},
			]);
		});

		it("should leave non-start placeConfiguration.name out of universe.displayName", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				place("start", { isStart: true }),
				place("lobby", { isStart: false }),
				placeConfig("lobby", { name: "Lobby" }),
				placeConfig("start", { name: "My Place" }),
			]);

			assert(result !== undefined);

			expect(result.entry.displayName).toBe("My Place");
			expect(
				result.warnings
					.filter((warning) => warning.kind === "blocked")
					.filter((warning) => warning.mantlePath === "placeConfiguration_lobby.name"),
			).toStrictEqual([]);
		});

		it("should leave displayName untouched when no places have isStart true", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				place("start", { isStart: false }),
				placeConfig("start", { name: "My Place" }),
			]);

			assert(result !== undefined);

			expect(result.entry.displayName).toBeNil();
			expect(result.warnings).toStrictEqual([]);
		});

		it("should not treat isStart=true on a non-place resource as a start place", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ isStart: true }),
				place("start", { isStart: true }),
				placeConfig("start", { name: "My Place" }),
			]);

			assert(result !== undefined);

			expect(result.entry.displayName).toBe("My Place");
			expect(result.warnings).toStrictEqual([
				{
					bedrockPath: "universe.displayName",
					kind: "interpretive",
					mantlePath: "placeConfiguration_start.name",
					rule: "start-place-name-to-display-name",
				},
			]);
		});

		it("should leave displayName untouched when no placeConfiguration matches the start key", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				place("start", { isStart: true }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should omit displayName and emit ambiguous when multiple places have isStart true", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				place("start", { isStart: true }),
				place("alt-start", { isStart: true }),
				placeConfig("start", { name: "Primary" }),
				placeConfig("alt-start", { name: "Alternate" }),
			]);

			assert(result !== undefined);

			expect(result.entry.displayName).toBeNil();
			expect(result.warnings).toIncludeAllPartialMembers([
				{
					kind: "ambiguous",
					mantlePath: "place_*.isStart",
				},
			]);
		});

		it("should silently skip a placeConfiguration whose name is non-string", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				place("start", { isStart: true }),
				placeConfig("start", { name: 42 }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should silently skip a placeConfiguration whose inputs is not an object", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				place("start", { isStart: true }),
				placeConfig("start", "not-an-object"),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should silently skip a place resource whose inputs is not an object", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				place("start", "not-an-object"),
				placeConfig("start", { name: "My Place" }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(
				result.warnings
					.filter((warning) => warning.kind === "blocked")
					.filter((warning) => warning.mantlePath === "placeConfiguration_start.name"),
			).toStrictEqual([]);
		});
	});

	describe("blocked experienceConfiguration fields fold", () => {
		it.for<[label: string, field: string, value: unknown, reason: string]>([
			["genre", "genre", "All", "Roblox does not expose `genre` via Open Cloud"],
			["isForSale", "isForSale", false, "paid-access flag has no Open Cloud equivalent"],
			["price", "price", 25, "paid-access flag has no Open Cloud equivalent"],
			[
				"studioAccessToApisAllowed",
				"studioAccessToApisAllowed",
				true,
				"Open Cloud does not currently expose a write endpoint for studio API access",
			],
			[
				"permissions",
				"permissions",
				{ IsThirdPartyTeleportAllowed: false },
				"experienceConfiguration.permissions has no Open Cloud equivalent",
			],
			["isArchived", "isArchived", false, "isArchived has no Open Cloud equivalent"],
			["isFriendsOnly", "isFriendsOnly", true, "isFriendsOnly has no Open Cloud equivalent"],
		])(
			"should emit a blocked warning when %s is set",
			([, field, value, reason], { expect }) => {
				expect.assertions(1);

				const result = foldUniverse([
					experience(DEFAULT_EXPERIENCE_OUTPUTS),
					experienceConfig({ [field]: value }),
				]);

				assert(result !== undefined);

				expect(result.warnings).toStrictEqual([
					{
						kind: "blocked",
						mantlePath: `experienceConfiguration_singleton.${field}`,
						reason,
					},
				]);
			},
		);

		it("should emit no warning for a tracked field whose value is undefined", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ genre: undefined, isArchived: undefined }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should emit one warning per tracked field when several are populated together", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({
					genre: "All",
					isArchived: false,
					isForSale: false,
				}),
			]);

			assert(result !== undefined);

			expect(result.warnings).toIncludeAllPartialMembers([
				{ kind: "blocked", mantlePath: "experienceConfiguration_singleton.genre" },
				{ kind: "blocked", mantlePath: "experienceConfiguration_singleton.isForSale" },
				{ kind: "blocked", mantlePath: "experienceConfiguration_singleton.isArchived" },
			]);
		});

		it("should emit no warning when no experienceConfiguration is present", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([experience(DEFAULT_EXPERIENCE_OUTPUTS)]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should emit no warning when experienceConfiguration inputs is not an object", ({
			expect,
		}) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig("not-an-object"),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it.for<[label: string, key: string]>([
			["universeAvatarType", "universeAvatarType"],
			["universeAvatarMinScales", "universeAvatarMinScales"],
			["universeAvatarMaxScales", "universeAvatarMaxScales"],
			["universeAvatarAssetOverrides", "universeAvatarAssetOverrides"],
			["a forward-looking universeAvatarFoo", "universeAvatarFoo"],
		])("should emit a blocked warning for the %s glob match", ([, key], { expect }) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ [key]: "PlayerChoice" }),
			]);

			assert(result !== undefined);

			expect(result.warnings).toStrictEqual([
				{
					kind: "blocked",
					mantlePath: `experienceConfiguration_singleton.${key}`,
					reason: "avatar configuration has no Open Cloud equivalent",
				},
			]);
		});

		it("should not glob-match keys that lack the universeAvatar prefix", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ universeAnimationType: "PlayerChoice" }),
			]);

			assert(result !== undefined);

			expect(result.entry).toStrictEqual({ universeId: "1" });
			expect(result.warnings).toStrictEqual([]);
		});

		it("should skip a universeAvatar key whose value is undefined", ({ expect }) => {
			expect.assertions(1);

			const result = foldUniverse([
				experience(DEFAULT_EXPERIENCE_OUTPUTS),
				experienceConfig({ universeAvatarType: undefined }),
			]);

			assert(result !== undefined);

			expect(result.warnings).toStrictEqual([]);
		});
	});

	describe("experience groupId fold", () => {
		it("should carry experience.inputs.groupId onto the universe entry", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([
				{
					key: "singleton",
					dependencies: [],
					inputs: { groupId: 12345 },
					kind: "experience",
					outputs: DEFAULT_EXPERIENCE_OUTPUTS,
				},
			]);

			assert(result !== undefined);

			expect(result.entry.groupId).toBe("12345");
			expect(result.warnings).toStrictEqual([]);
		});

		it("should accept a groupId that Mantle stored as a string", ({ expect }) => {
			expect.assertions(1);

			const result = foldUniverse([
				{
					key: "singleton",
					dependencies: [],
					inputs: { groupId: "678" },
					kind: "experience",
					outputs: DEFAULT_EXPERIENCE_OUTPUTS,
				},
			]);

			assert(result !== undefined);

			expect(result.entry.groupId).toBe("678");
		});

		it("should omit groupId from the entry when Mantle has none", ({ expect }) => {
			expect.assertions(2);

			const result = foldUniverse([experience(DEFAULT_EXPERIENCE_OUTPUTS)]);

			assert(result !== undefined);

			expect(result.entry).not.toHaveProperty("groupId");
			expect(result.warnings).toStrictEqual([]);
		});

		it("should omit groupId from the entry when the experience inputs are not an object", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = foldUniverse([
				{
					key: "singleton",
					dependencies: [],
					inputs: undefined,
					kind: "experience",
					outputs: DEFAULT_EXPERIENCE_OUTPUTS,
				},
			]);

			assert(result !== undefined);

			expect(result.entry).not.toHaveProperty("groupId");
		});

		it("should read groupId from the experience resource even when other resources precede it", ({
			expect,
		}) => {
			expect.assertions(1);

			const result = foldUniverse([
				experienceConfig({ allowPrivateServers: undefined }),
				{
					key: "singleton",
					dependencies: [],
					inputs: { groupId: 12345 },
					kind: "experience",
					outputs: DEFAULT_EXPERIENCE_OUTPUTS,
				},
			]);

			assert(result !== undefined);

			expect(result.entry.groupId).toBe("12345");
		});
	});
});
