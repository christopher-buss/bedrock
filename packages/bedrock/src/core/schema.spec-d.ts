import { describe, expectTypeOf, it } from "vitest";

import { none, type None } from "./none.ts";
import type {
	BadgeEntry,
	Config,
	DeveloperProductEntry,
	EnvironmentEntry,
	GamePassEntry,
	PlaceEntry,
	RedactedGamePassOverride,
	RedactedPlaceOverride,
	ResolvedPlaceEntry,
	ResolvedUniverseEntry,
	StateConfig,
	UniverseEntry,
} from "./schema.ts";

const STATE: StateConfig = { backend: "gist", gistId: "test" };

describe("Config", () => {
	it("should accept only the two top-level orphan policies", () => {
		expectTypeOf<Config["orphans"]>().toEqualTypeOf<"error" | "retire" | undefined>();

		const config = {
			environments: { production: {} },
			orphans: "retire",
		} as const satisfies Config;

		expectTypeOf(config).toExtend<Config>();

		// @ts-expect-error Unsupported policy.
		const invalid: Config = { environments: { production: {} }, orphans: "delete" };

		expectTypeOf(invalid).toExtend<Config>();
	});

	it("should require environments to be a Record of EnvironmentEntry rather than optional", () => {
		expectTypeOf<Config["environments"]>().not.toBeUndefined();
	});

	it("should reject Config that omits the required environments field", () => {
		// @ts-expect-error environments is required and must be present.
		const config: Config = { state: STATE };

		expectTypeOf(config).toExtend<Config>();
	});

	it("should accept Config with root state plus environments without state on each entry", () => {
		const config = {
			environments: { production: {} },
			state: STATE,
		} as const satisfies Config;

		expectTypeOf(config).toExtend<Config>();
	});

	it("should accept Config with no root state when every environment entry carries its own state", () => {
		const config = {
			environments: {
				production: { state: STATE },
				staging: { state: STATE },
			},
		} as const satisfies Config;

		expectTypeOf(config).toExtend<Config>();
	});

	it("should narrow state on Config to StateConfig | undefined so the deploy boundary handles the missing case", () => {
		expectTypeOf<Config["state"]>().toEqualTypeOf<StateConfig | undefined>();
	});
});

type PlaceOverlayEntry = NonNullable<EnvironmentEntry["places"]>[string];
type UniverseOverlayEntry = NonNullable<EnvironmentEntry["universe"]>;
type PassesOverlayEntry = NonNullable<EnvironmentEntry["passes"]>[string];
type ProductsOverlayEntry = NonNullable<EnvironmentEntry["products"]>[string];
type BadgesOverlayEntry = NonNullable<EnvironmentEntry["badges"]>[string];

describe("EnvironmentEntry overlay shapes", () => {
	it("should accept a places overlay entry with or without placeId", () => {
		const adopted = { placeId: "1234" } as const satisfies PlaceOverlayEntry;
		const provisioned = {
			filePath: "places/staging.rbxl",
		} as const satisfies PlaceOverlayEntry;

		expectTypeOf(adopted).toExtend<PlaceOverlayEntry>();
		expectTypeOf(provisioned).toExtend<PlaceOverlayEntry>();
	});

	it("should accept templatePlaceId on a places overlay entry", () => {
		expectTypeOf<PlaceOverlayEntry["templatePlaceId"]>().toEqualTypeOf<string | undefined>();
	});

	it("should accept a universe overlay declaring only universeId", () => {
		const overlay = { universeId: "9999999999" } as const satisfies UniverseOverlayEntry;

		expectTypeOf(overlay).toExtend<UniverseOverlayEntry>();
	});

	it("should accept a universe overlay that omits universeId in favour of root authority", () => {
		const overlay = { voiceChatEnabled: true } as const satisfies UniverseOverlayEntry;

		expectTypeOf(overlay).toExtend<UniverseOverlayEntry>();
	});

	it("should keep every universe overlay field optional so the runtime XOR rule decides whether universeId must appear", () => {
		const overlay = {} as const satisfies UniverseOverlayEntry;

		expectTypeOf(overlay).toExtend<UniverseOverlayEntry>();
	});

	it("should keep every passes overlay field optional", () => {
		const overlay = {} as const satisfies PassesOverlayEntry;

		expectTypeOf(overlay).toExtend<PassesOverlayEntry>();
	});
});

describe("EnvironmentEntry passes overlay redacted shape", () => {
	it("should accept boolean and the per-field RedactedGamePassOverride object alike", () => {
		expectTypeOf<PassesOverlayEntry["redacted"]>().toEqualTypeOf<
			boolean | RedactedGamePassOverride | undefined
		>();
	});

	it("should reject a present undefined on a redacted override field", () => {
		// @ts-expect-error a present redacted key needs a value.
		const override: RedactedGamePassOverride = { price: undefined };

		expectTypeOf(override).toExtend<RedactedGamePassOverride>();
	});

	it("should accept a passes overlay entry that declares the redacted object override form", () => {
		const overlay = {
			redacted: { name: "Closed Beta" },
		} as const satisfies PassesOverlayEntry;

		expectTypeOf(overlay).toExtend<PassesOverlayEntry>();
	});

	it("should still accept a passes overlay entry that declares redacted as a boolean", () => {
		const overlay = { redacted: true } as const satisfies PassesOverlayEntry;

		expectTypeOf(overlay).toExtend<PassesOverlayEntry>();
	});
});

describe("EnvironmentEntry passes overlay import", () => {
	it("should accept an importId with the accept-local-file icon baseline", () => {
		const overlay = {
			iconBaseline: "accept-local-file",
			importId: "9876543210",
		} as const satisfies PassesOverlayEntry;

		expectTypeOf(overlay).toExtend<PassesOverlayEntry>();
	});

	it("should reject a wrong-typed importId or icon baseline", () => {
		// @ts-expect-error importId is a Roblox id string.
		const id: PassesOverlayEntry = { importId: 9_876_543_210 };
		// @ts-expect-error accept-local-file is the only icon baseline.
		const baseline: PassesOverlayEntry = { iconBaseline: "download" };

		expectTypeOf([id, baseline]).toExtend<ReadonlyArray<PassesOverlayEntry>>();
	});

	it("should reject importId on a root passes entry", () => {
		const entry = {
			name: "VIP Pass",
			description: "Grants VIP perks.",
			icon: { "en-us": "vip.png" },
			// @ts-expect-error importId is accepted only on an Environment
			// overlay.
			importId: "9876543210",
		} satisfies GamePassEntry;

		expectTypeOf(entry).toExtend<GamePassEntry>();
	});
});

describe("EnvironmentEntry products and badges overlay import", () => {
	it("should accept an importId with the accept-local-file icon baseline", () => {
		const overlay = {
			iconBaseline: "accept-local-file",
			importId: "9876543210",
		} as const;

		expectTypeOf(overlay).toExtend<ProductsOverlayEntry>();
		expectTypeOf(overlay).toExtend<BadgesOverlayEntry>();
	});

	it("should reject a wrong-typed importId or icon baseline", () => {
		// @ts-expect-error importId is a Roblox id string.
		const productId: ProductsOverlayEntry = { importId: 9_876_543_210 };
		// @ts-expect-error accept-local-file is the only icon baseline.
		const productBaseline: ProductsOverlayEntry = { iconBaseline: "download" };
		// @ts-expect-error importId is a Roblox id string.
		const badgeId: BadgesOverlayEntry = { importId: 9_876_543_210 };
		// @ts-expect-error accept-local-file is the only icon baseline.
		const badgeBaseline: BadgesOverlayEntry = { iconBaseline: "download" };

		expectTypeOf([productId, productBaseline]).toExtend<ReadonlyArray<ProductsOverlayEntry>>();
		expectTypeOf([badgeId, badgeBaseline]).toExtend<ReadonlyArray<BadgesOverlayEntry>>();
	});

	it("should reject importId on a root products or badges entry", () => {
		const product = {
			name: "Gem Pack",
			description: "Gems.",
			// @ts-expect-error importId is accepted only on an Environment
			// overlay.
			importId: "9876543210",
		} satisfies DeveloperProductEntry;
		const badge = {
			name: "First Win",
			description: "Win a round.",
			icon: { "en-us": "win.png" },
			// @ts-expect-error importId is accepted only on an Environment
			// overlay.
			importId: "9876543210",
		} satisfies BadgeEntry;

		expectTypeOf(product).toExtend<DeveloperProductEntry>();
		expectTypeOf(badge).toExtend<BadgeEntry>();
	});
});

describe("EnvironmentEntry overlay derivation", () => {
	it("should match the keys of GamePassEntry on a passes overlay entry", () => {
		expectTypeOf<keyof PassesOverlayEntry>().toEqualTypeOf<
			"iconBaseline" | "importId" | Exclude<keyof GamePassEntry, "movedFrom">
		>();
	});

	it("should match the keys of ResolvedPlaceEntry on a places overlay entry", () => {
		expectTypeOf<keyof PlaceOverlayEntry>().toEqualTypeOf<
			Exclude<keyof ResolvedPlaceEntry, "movedFrom">
		>();
	});

	it("should match the keys of UniverseEntry on a universe overlay", () => {
		expectTypeOf<keyof UniverseOverlayEntry>().toEqualTypeOf<keyof UniverseEntry>();
	});
});

describe("Config XOR — accepted root shapes", () => {
	it("should accept a config that declares universeId on the root universe block only", () => {
		const config = {
			environments: { production: {} },
			universe: { universeId: "111" },
		} as const satisfies Config;

		expectTypeOf(config).toExtend<Config>();
	});

	it("should accept a config that omits the universe block at the root and on every environment", () => {
		const config = {
			environments: { production: {} },
		} as const satisfies Config;

		expectTypeOf(config).toExtend<Config>();
	});
});

describe("Config XOR — accepted env shapes", () => {
	it("should accept a config that declares universeId on every environment overlay only", () => {
		const config = {
			environments: {
				production: { universe: { universeId: "111" } },
				staging: { universe: { universeId: "222" } },
			},
		} as const satisfies Config;

		expectTypeOf(config).toExtend<Config>();
	});

	it("should accept a root universe block carrying shared fields without universeId when every env supplies one", () => {
		const config = {
			environments: {
				production: { universe: { universeId: "111" } },
			},
			universe: { desktopEnabled: true, voiceChatEnabled: true },
		} as const satisfies Config;

		expectTypeOf(config).toExtend<Config>();
	});
});

describe("Config XOR — rejected shapes", () => {
	it("should reject a config that declares universeId on both the root and an environment overlay", () => {
		// @ts-expect-error universeId on root and per-env overlay must not
		// coexist.
		const config: Config = {
			environments: { production: { universe: { universeId: "999" } } },
			universe: { universeId: "111" },
		};

		expectTypeOf(config).toExtend<Config>();
	});

	it("should reject root universeId paired with an env overlay that also declares one in any other environment slot", () => {
		// @ts-expect-error universeId on root and per-env overlay must not
		// coexist.
		const config: Config = {
			environments: {
				staging: { universe: { universeId: "222" } },
			},
			universe: { universeId: "111" },
		};

		expectTypeOf(config).toExtend<Config>();
	});
});

describe("UniverseEntry / ResolvedUniverseEntry split", () => {
	it("should expose universeId as optional on the authored UniverseEntry so authors can supply it per-environment", () => {
		expectTypeOf<UniverseEntry["universeId"]>().toEqualTypeOf<string | undefined>();
	});

	it("should leave universeId optional on the post-merge ResolvedUniverseEntry, since a provisioned universe names none", () => {
		expectTypeOf<ResolvedUniverseEntry["universeId"]>().toEqualTypeOf<string | undefined>();
	});

	it("should accept startPlace as an optional place Key on UniverseEntry", () => {
		expectTypeOf<UniverseEntry["startPlace"]>().toEqualTypeOf<string | undefined>();

		// @ts-expect-error startPlace names a place entry by its Key.
		const invalid: UniverseEntry = { startPlace: 7 };

		expectTypeOf(invalid).toExtend<UniverseEntry>();
	});

	it("should keep ResolvedUniverseEntry and UniverseEntry apart, since a resolved field may carry undefined", () => {
		expectTypeOf<ResolvedUniverseEntry>().not.toExtend<UniverseEntry>();
		expectTypeOf<UniverseEntry>().not.toExtend<ResolvedUniverseEntry>();
	});

	it("should accept an optional digit-string groupId on both sides of the split", () => {
		expectTypeOf<UniverseEntry["groupId"]>().toEqualTypeOf<string | undefined>();
		expectTypeOf<ResolvedUniverseEntry["groupId"]>().toEqualTypeOf<string | undefined>();
		expectTypeOf<{ groupId: number }>().not.toExtend<UniverseEntry>();
	});

	it("should leave every non-identity universe field optional on both sides of the split", () => {
		expectTypeOf<UniverseEntry["voiceChatEnabled"]>().toEqualTypeOf<boolean | undefined>();
		expectTypeOf<ResolvedUniverseEntry["voiceChatEnabled"]>().toEqualTypeOf<
			boolean | undefined
		>();
	});
});

describe("PlaceEntry / ResolvedPlaceEntry split", () => {
	it("should expose filePath plus the optional metadata fields at the root PlaceEntry level", () => {
		expectTypeOf<keyof PlaceEntry>().toEqualTypeOf<
			| "description"
			| "displayName"
			| "filePath"
			| "icon"
			| "movedFrom"
			| "redacted"
			| "serverSize"
			| "templatePlaceId"
		>();
		expectTypeOf<PlaceEntry["templatePlaceId"]>().toEqualTypeOf<string | undefined>();
		expectTypeOf<PlaceEntry["filePath"]>().toEqualTypeOf<string | undefined>();
		expectTypeOf<PlaceEntry["displayName"]>().toEqualTypeOf<string | undefined>();
		expectTypeOf<PlaceEntry["description"]>().toEqualTypeOf<string | undefined>();
		expectTypeOf<PlaceEntry["serverSize"]>().toEqualTypeOf<number | undefined>();
	});

	it("should add an optional placeId and templatePlaceId on ResolvedPlaceEntry alongside the metadata fields", () => {
		expectTypeOf<keyof ResolvedPlaceEntry>().toEqualTypeOf<
			| "description"
			| "displayName"
			| "filePath"
			| "icon"
			| "movedFrom"
			| "placeId"
			| "redacted"
			| "serverSize"
			| "templatePlaceId"
		>();
		expectTypeOf<ResolvedPlaceEntry["filePath"]>().toEqualTypeOf<string | undefined>();
		expectTypeOf<ResolvedPlaceEntry["placeId"]>().toEqualTypeOf<string | undefined>();
	});

	it("should keep ResolvedPlaceEntry and PlaceEntry apart, since a resolved field may carry undefined", () => {
		expectTypeOf<ResolvedPlaceEntry>().not.toExtend<PlaceEntry>();
		expectTypeOf<PlaceEntry>().not.toExtend<ResolvedPlaceEntry>();
	});
});

// Some Config keys are deliberately not environment-overridable, and some
// EnvironmentEntry fields carry environment-only metadata that has no Config
// counterpart. Adding to or removing from these unions is the explicit way to
// opt new fields out of the symmetric overlay surface.
type NonOverridableConfigKey =
	| "codegen"
	| "displayNamePrefix"
	| "environments"
	| "extends"
	| "orphans"
	| "plugins";
type EnvironmentMetadataKey =
	| "allowDeferredCreates"
	| "label"
	| "paymentSource"
	| "redacted"
	| "spendLimit";
type OverridableConfigKey = Exclude<keyof Config, NonOverridableConfigKey>;
type EnvironmentEntryKey = Exclude<keyof Required<EnvironmentEntry>, EnvironmentMetadataKey>;

type MissingOverlayKeys = Exclude<OverridableConfigKey, EnvironmentEntryKey>;
type ExtraOverlayKeys = Exclude<EnvironmentEntryKey, OverridableConfigKey>;

// Compile-time assertions surface as descriptive string-literal types when
// they fail. `MissingOverlayKeys` and `ExtraOverlayKeys` should both be
// `never`; if a contributor adds a Config field without declaring an
// overlay for it (or vice versa), the assertion's failed type names the
// offending key directly in the error message.
type AssertNoMissingOverlay = [MissingOverlayKeys] extends [never]
	? true
	: `EnvironmentEntry is missing an overlay field for Config keys: ${Extract<MissingOverlayKeys, string>}. Add the field with the correct overlay shape, or add the key name to NonOverridableConfigKey if it should be deliberately excluded.`;

type AssertNoExtraOverlay = [ExtraOverlayKeys] extends [never]
	? true
	: `EnvironmentEntry declares overlay fields for keys not present in Config's overridable set: ${Extract<ExtraOverlayKeys, string>}. Either remove the field, add the corresponding Config field, or add the key name to EnvironmentMetadataKey if it should be deliberately excluded as environment-only metadata.`;

describe("EnvironmentEntry exhaustiveness", () => {
	it("should declare an overlay field for every overridable Config key", () => {
		expectTypeOf<AssertNoMissingOverlay>().toEqualTypeOf<true>();
	});

	it("should not declare overlay fields for keys outside Config's overridable set", () => {
		expectTypeOf<AssertNoExtraOverlay>().toEqualTypeOf<true>();
	});
});

describe("none sentinel", () => {
	it("should accept none on pass, product, and universe off-able fields", () => {
		const config = {
			environments: {
				staging: {
					passes: { vip: { price: none } },
					products: { gems: { price: none } },
					universe: { privateServerPriceRobux: none, twitchSocialLink: none },
				},
			},
			passes: {
				vip: { name: "VIP", description: "d", icon: { "en-us": "v.png" }, price: none },
			},
			products: { gems: { name: "Gems", description: "d", price: none } },
			universe: { discordSocialLink: none, privateServerPriceRobux: none, universeId: "1" },
		} as const satisfies Config;

		expectTypeOf(config).toExtend<Config>();
	});

	it("should accept an experience icon map or none on the universe", () => {
		const config = {
			environments: { staging: { universe: { icon: none } } },
			universe: { icon: { "en-us": "assets/icon.png" }, universeId: "1" },
		} as const satisfies Config;

		expectTypeOf(config).toExtend<Config>();
		expectTypeOf<ResolvedUniverseEntry["icon"]>().toEqualTypeOf<
			Record<"en-us", string> | undefined
		>();
	});

	it("should reject an experience icon that is a bare path", () => {
		expectTypeOf<"assets/icon.png">().not.toExtend<UniverseEntry["icon"]>();
	});

	it("should accept a place icon map or none on a place", () => {
		const config = {
			environments: {
				staging: { places: { lobby: { icon: none, placeId: "4712" } } },
			},
			places: { lobby: { icon: { "en-us": "assets/lobby.png" } } },
		} as const satisfies Config;

		expectTypeOf(config).toExtend<Config>();
		expectTypeOf<ResolvedPlaceEntry["icon"]>().toEqualTypeOf<
			Record<"en-us", string> | undefined
		>();
	});

	it("should reject a place icon that is a bare path", () => {
		expectTypeOf<"assets/lobby.png">().not.toExtend<PlaceEntry["icon"]>();
	});

	it("should reject none on a universe boolean flag", () => {
		expectTypeOf<None>().not.toExtend<UniverseEntry["voiceChatEnabled"]>();
	});

	it("should keep none out of the resolved universe entry", () => {
		expectTypeOf<None>().not.toExtend<ResolvedUniverseEntry["privateServerPriceRobux"]>();
	});
});

describe("present undefined on a resource field", () => {
	it("should reject undefined on a pass price", () => {
		// @ts-expect-error a present key must carry a value; write none or omit
		// the key.
		const entry: GamePassEntry = {
			name: "V",
			description: "d",
			icon: { "en-us": "v" },
			price: undefined,
		};

		expectTypeOf(entry).toExtend<GamePassEntry>();
	});

	it("should reject undefined on a place server size", () => {
		// @ts-expect-error a present key must carry a value.
		const entry: PlaceEntry = { serverSize: undefined };

		expectTypeOf(entry).toExtend<PlaceEntry>();
	});

	it("should reject undefined on a universe flag", () => {
		// @ts-expect-error a present key must carry a value.
		const entry: UniverseEntry = { voiceChatEnabled: undefined };

		expectTypeOf(entry).toExtend<UniverseEntry>();
	});

	it("should reject undefined on a universe social link", () => {
		// @ts-expect-error a present key must carry a value; write none to clear
		// it.
		const entry: UniverseEntry = { discordSocialLink: undefined };

		expectTypeOf(entry).toExtend<UniverseEntry>();
	});

	it("should reject undefined on a product overlay price", () => {
		// @ts-expect-error a present key must carry a value; write none or omit
		// the key.
		const overlay: EnvironmentEntry = { products: { gems: { price: undefined } } };

		expectTypeOf(overlay).toExtend<EnvironmentEntry>();
	});
});

describe("untrack markers", () => {
	it("should accept exclusive markers at root and overlay entries", () => {
		expectTypeOf<{
			environments: {
				production: {
					passes: { old: { retired: "untrack" } };
					places: { old: { retired: "untrack" } };
					products: { old: { retired: "untrack" } };
				};
			};
			passes: { old: { retired: "untrack" } };
			places: { old: { retired: "untrack" } };
			products: { old: { retired: "untrack" } };
		}>().toExtend<Config>();
	});

	it("should reject markers mixed with live fields or unsupported retirement values", () => {
		type Pass = NonNullable<Config["passes"]>[string];

		expectTypeOf<{ name: "Mixed"; retired: "untrack" }>().not.toExtend<Pass>();
		expectTypeOf<{ retired: true }>().toExtend<Pass>();
		expectTypeOf<{ name: string; retired: true }>().not.toExtend<Pass>();
		expectTypeOf<{ passes: { vip: { retired: true } } }>().toExtend<EnvironmentEntry>();
		expectTypeOf<{ retired: false }>().not.toExtend<Pass>();
	});
});

describe("RedactedPlaceOverride", () => {
	it("should accept an en-us placeholder icon map", () => {
		const override = {
			icon: { "en-us": "assets/hidden.png" },
		} as const satisfies RedactedPlaceOverride;

		expectTypeOf(override).toExtend<RedactedPlaceOverride>();
	});

	it("should reject a placeholder icon that is a bare path", () => {
		// @ts-expect-error the placeholder icon is a locale-keyed map.
		const override: RedactedPlaceOverride = { icon: "assets/hidden.png" };

		expectTypeOf(override).toExtend<RedactedPlaceOverride>();
	});
});
