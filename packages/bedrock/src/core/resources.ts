import type { SocialLink } from "@bedrock-rbx/ocale/universes";

import type { Except } from "type-fest";

import {
	asResourceKey,
	type ResourceKey,
	type RobloxAssetId,
	type Sha256Hex,
} from "../types/ids.ts";

/**
 * Desired state for a game pass, as declared in user config.
 *
 * Each field is `readonly` because desired state is treated as an immutable
 * snapshot once normalized by `buildDesired`; downstream consumers (`diff`,
 * drivers) must not mutate it.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { asResourceKey, asSha256Hex, type GamePassDesiredState } from "@bedrock-rbx/core";
 *
 * const pass: GamePassDesiredState = {
 *     description: "Grants VIP perks.",
 *     icon: { "en-us": "assets/vip-icon.png" },
 *     iconFileHashes: {
 *         "en-us": asSha256Hex(
 *             "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *         ),
 *     },
 *     key: asResourceKey("vip-pass"),
 *     kind: "gamePass",
 *     name: "VIP Pass",
 *     price: undefined,
 * };
 *
 * expect(pass.kind).toBe("gamePass");
 * expect(pass.price).toBeUndefined();
 * ```
 */
export interface GamePassDesiredState {
	/**
	 * User-supplied key; stable across deploys; used to correlate desired with
	 * current.
	 */
	readonly key: ResourceKey;
	/** User-facing game-pass name as shown on the Roblox storefront. */
	readonly name: string;
	/** User-facing description shown on the game-pass detail page. */
	readonly description: string;
	/**
	 * Locale-keyed icon paths declared on the authored config. The Roblox
	 * game-pass API is monolingual, so only the `"en-us"` icon is ever
	 * uploaded; the map shape mirrors `UniverseDesiredState.icon` for
	 * cross-kind parity. Absent when the config declares no icon.
	 */
	readonly icon?: Record<"en-us", string>;
	/**
	 * SHA-256 digests of the local icon files keyed by the same locales as
	 * the icon map. The diff compares this map against the prior current
	 * state so the driver re-uploads only when a file's bytes change.
	 * Absent when `icon` is absent.
	 */
	readonly iconFileHashes?: Record<"en-us", Sha256Hex>;
	/**
	 * Whether Roblox managed pricing is enabled. Omitted historical state is
	 * treated as disabled; normalized desired state always sets this field.
	 * @since 0.4.0
	 */
	readonly isManagedPricingEnabled?: boolean;
	/** Discriminator tag for the `ResourceDesiredState` union. */
	readonly kind: "gamePass";
	/** Transient previous key to adopt before diffing; never persisted. */
	readonly movedFrom?: string;
	/**
	 * Robux price. `undefined` means off-sale (mirrors Mantle's `Option<u32>`;
	 * the state parser normalizes JSON `null` to `undefined` at the wire
	 * boundary per the project type convention).
	 */
	readonly price: number | undefined;
}

/**
 * Desired state for a place: one of the levels a universe serves, backed by
 * an `.rbxl` or `.rbxlx` file, or by config alone.
 *
 * `placeId` sits on desired state for an adopted place, whose entry names
 * the existing place ID. A provisioned place has no desired `placeId`; its
 * ID is an output, like {@link GamePassOutputs.assetId}. `filePath` and
 * `fileHash` describe the local file the driver publishes; `buildDesired`
 * computes `fileHash` from the file bytes so `diff` can detect drift without
 * re-uploading unchanged content. Both are `undefined` for a config-only
 * place, which declares no file and publishes no version.
 *
 * `displayName`, `description`, and
 * `serverSize` are optional metadata fields routed through
 * `PlacesClient.update`; `undefined` leaves the server value untouched.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import {
 *     asResourceKey,
 *     asRobloxAssetId,
 *     asSha256Hex,
 *     type PlaceDesiredState,
 * } from "@bedrock-rbx/core";
 *
 * const place: PlaceDesiredState = {
 *     description: undefined,
 *     displayName: "Start Place",
 *     fileHash: asSha256Hex(
 *         "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *     ),
 *     filePath: "places/start.rbxl",
 *     key: asResourceKey("start-place"),
 *     kind: "place",
 *     placeId: asRobloxAssetId("4711"),
 *     serverSize: 50,
 * };
 *
 * expect(place.kind).toBe("place");
 * expect(place.displayName).toBe("Start Place");
 * expect(place.description).toBeUndefined();
 * expect(place.serverSize).toBe(50);
 * ```
 *
 * @example
 *
 * A config-only place carries no file fields at all, so the driver patches
 * its metadata and publishes nothing.
 *
 * ```ts
 * import { asResourceKey, asRobloxAssetId, type PlaceDesiredState } from "@bedrock-rbx/core";
 *
 * const configOnly: PlaceDesiredState = {
 *     description: undefined,
 *     displayName: "Start Place",
 *     fileHash: undefined,
 *     filePath: undefined,
 *     key: asResourceKey("start-place"),
 *     kind: "place",
 *     placeId: asRobloxAssetId("4711"),
 *     serverSize: 50,
 * };
 *
 * expect(configOnly.filePath).toBeUndefined();
 * expect(configOnly.fileHash).toBeUndefined();
 * expect(configOnly.serverSize).toBe(50);
 * ```
 */
export interface PlaceDesiredState {
	/**
	 * User-supplied key; stable across deploys; used to correlate desired with
	 * current.
	 */
	readonly key: ResourceKey;
	/**
	 * User-facing place description; `undefined` leaves the server value
	 * untouched.
	 */
	readonly description: string | undefined;
	/**
	 * User-facing place name; `undefined` leaves the server value untouched.
	 */
	readonly displayName: string | undefined;
	/**
	 * SHA-256 hex digest of the place file, computed by `buildDesired` in
	 * shell. `undefined` for a config-only place.
	 */
	readonly fileHash: Sha256Hex | undefined;
	/**
	 * Path to the `.rbxl` or `.rbxlx` file on disk, relative to the config
	 * file. `undefined` for a config-only place: one bedrock reconciles by
	 * metadata alone, publishing no version.
	 */
	readonly filePath: string | undefined;
	/**
	 * Locale-keyed place-icon paths. A present key with `undefined` removes
	 * the icon from the place; an absent key leaves it unmanaged.
	 * @since 0.5.2
	 */
	readonly icon?: Record<"en-us", string> | undefined;
	/**
	 * SHA-256 digests of the local place-icon files, keyed like `icon`.
	 * Absent unless `icon` names a file.
	 * @since 0.5.2
	 */
	readonly iconFileHashes?: Record<"en-us", Sha256Hex>;
	/** Discriminator tag for the `ResourceDesiredState` union. */
	readonly kind: "place";
	/** Transient previous key to adopt before diffing; never persisted. */
	readonly movedFrom?: string;
	/**
	 * Existing Roblox place ID the config adopts. Absent for a provisioned
	 * place, whose ID Roblox assigns on create and State records in
	 * {@link PlaceOutputs.placeId}.
	 */
	readonly placeId?: RobloxAssetId;
	/**
	 * Maximum players per server; positive integer. `undefined` leaves the
	 * server value untouched.
	 */
	readonly serverSize: number | undefined;
	/**
	 * Template place a provisioned place is copied from on create; absent
	 * copies Roblox's Baseplate. Never compared for drift.
	 * @since unreleased
	 */
	readonly templatePlaceId?: RobloxAssetId;
}

/**
 * Ordered list of optional metadata fields the driver routes through
 * `PlacesClient.update`. Iterated by `placeKind.fieldsEqual` and the place
 * driver's parameter translator so drift detection and the constructed
 * `updateMask` cannot drift apart.
 */
export const PLACE_MANAGED_METADATA_FIELDS = ["displayName", "description", "serverSize"] as const;

/**
 * Roblox-assigned values of a place: the ID of a place bedrock provisioned,
 * the version number of its last publish, and its icon images.
 *
 * @since 0.1.0
 */
export interface PlaceOutputs {
	/**
	 * Locale-keyed image asset IDs of the place icon. Absent while the place
	 * has no managed icon.
	 * @since 0.5.2
	 */
	readonly iconAssetIds?: Record<"en-us", RobloxAssetId>;
	/**
	 * Roblox ID of a place bedrock provisioned. Absent for an adopted place,
	 * whose config names the ID.
	 * @since unreleased
	 */
	readonly placeId?: RobloxAssetId;
	/**
	 * Auto-incrementing version number assigned by Roblox on every publish.
	 * `undefined` for a config-only place bedrock has never published.
	 */
	readonly versionNumber: number | undefined;
}

/**
 * Desired state for the singleton universe a config manages.
 *
 * The universe is adopted when the config names its `universeId`, and
 * provisioned when it does not: bedrock then creates the universe and
 * records its ID in {@link UniverseOutputs}. Either way bedrock reconciles
 * the declared managed fields against it.
 *
 * Most managed fields use `T | undefined` to mean "unmanaged": the diff
 * treats `undefined` as absent and the driver omits the field from the
 * `updateMask`. The clearable fields (`privateServerPriceRobux` and each
 * social link) are additionally key-presence aware: a present key with
 * `undefined`, which is what a config value of `none` resolves to, tells
 * the driver to clear the server value (ocale emits JSON `null`), while an
 * absent key leaves the server value untouched.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import {
 *     asRobloxAssetId,
 *     UNIVERSE_SINGLETON_KEY,
 *     type UniverseDesiredState,
 * } from "@bedrock-rbx/core";
 *
 * const universe: UniverseDesiredState = {
 *     consoleEnabled: undefined,
 *     desktopEnabled: true,
 *     discordSocialLink: { title: "Join our Discord", uri: "https://discord.gg/example" },
 *     displayName: "Fun Universe",
 *     key: UNIVERSE_SINGLETON_KEY,
 *     kind: "universe",
 *     mobileEnabled: false,
 *     privateServerPriceRobux: undefined,
 *     tabletEnabled: undefined,
 *     twitterSocialLink: undefined,
 *     universeId: asRobloxAssetId("1234567890"),
 *     voiceChatEnabled: true,
 *     vrEnabled: undefined,
 * };
 *
 * expect(universe.kind).toBe("universe");
 * expect("privateServerPriceRobux" in universe).toBeTrue();
 * expect(universe.discordSocialLink?.title).toBe("Join our Discord");
 * expect(universe.twitterSocialLink).toBeUndefined();
 * ```
 */
export interface UniverseDesiredState {
	/**
	 * Fixed singleton key (`"main"`); bedrock synthesizes it in
	 * `flattenConfig`.
	 */
	readonly key: ResourceKey;
	/**
	 * Whether console players can join; `undefined` leaves the server value
	 * untouched.
	 */
	readonly consoleEnabled: boolean | undefined;
	/**
	 * Whether desktop players can join; `undefined` leaves the server value
	 * untouched.
	 */
	readonly desktopEnabled: boolean | undefined;
	/**
	 * Discord social link; tri-state (absent/undefined/set) — see interface
	 * JSDoc.
	 */
	readonly discordSocialLink?: SocialLink | undefined;
	/**
	 * Display name for the universe. `undefined` leaves the server
	 * value untouched. The driver routes declared updates through
	 * `PlacesClient.update` because the universe PATCH endpoint treats
	 * `displayName` as read-only.
	 */
	readonly displayName: string | undefined;
	/**
	 * Facebook social link; tri-state (absent/undefined/set) — see interface
	 * JSDoc.
	 */
	readonly facebookSocialLink?: SocialLink | undefined;
	/**
	 * Guilded social link; tri-state (absent/undefined/set) — see interface
	 * JSDoc.
	 */
	readonly guildedSocialLink?: SocialLink | undefined;
	/**
	 * Locale-keyed experience-icon paths. A present key with `undefined`
	 * removes the icon from the start place; an absent key leaves it
	 * unmanaged.
	 * @since 0.5.2
	 */
	readonly icon?: Record<"en-us", string> | undefined;
	/**
	 * SHA-256 digests of the local experience-icon files, keyed like `icon`.
	 * Absent unless `icon` names a file.
	 * @since 0.5.2
	 */
	readonly iconFileHashes?: Record<"en-us", Sha256Hex>;
	/** Discriminator tag for the `ResourceDesiredState` union. */
	readonly kind: "universe";
	/**
	 * Whether mobile players can join; `undefined` leaves the server value
	 * untouched.
	 */
	readonly mobileEnabled: boolean | undefined;
	/**
	 * Private-server price in Robux. A present key with `undefined`
	 * clears the server value on apply; an absent key leaves the server
	 * value untouched.
	 */
	readonly privateServerPriceRobux?: number | undefined;
	/**
	 * Roblox Group social link; tri-state (absent/undefined/set) — see
	 * interface JSDoc.
	 */
	readonly robloxGroupSocialLink?: SocialLink | undefined;
	/**
	 * Whether tablet players can join; `undefined` leaves the server value
	 * untouched.
	 */
	readonly tabletEnabled: boolean | undefined;
	/**
	 * Twitch social link; tri-state (absent/undefined/set) — see interface
	 * JSDoc.
	 */
	readonly twitchSocialLink?: SocialLink | undefined;
	/**
	 * Twitter social link; tri-state (absent/undefined/set) — see interface
	 * JSDoc.
	 */
	readonly twitterSocialLink?: SocialLink | undefined;
	/**
	 * Roblox universe ID the config names. Absent when the config names
	 * none, as for a universe bedrock provisions.
	 */
	readonly universeId?: RobloxAssetId;
	/** Public/private classification. Omission leaves visibility unmanaged. */
	readonly visibility?: "private" | "public";
	/**
	 * Whether voice chat is enabled; `undefined` leaves the server value
	 * untouched.
	 */
	readonly voiceChatEnabled: boolean | undefined;
	/**
	 * Whether VR players can join; `undefined` leaves the server value
	 * untouched.
	 */
	readonly vrEnabled: boolean | undefined;
	/**
	 * YouTube social link; tri-state (absent/undefined/set) — see interface
	 * JSDoc.
	 */
	readonly youtubeSocialLink?: SocialLink | undefined;
}

/**
 * Ordered list of optional boolean managed fields on {@link
 * UniverseDesiredState}.
 *
 * The driver translator and the diff's per-field equality guard both iterate
 * this list so they cannot drift apart. Order drives `updateMask` sequence in
 * generated requests.
 */
export const UNIVERSE_MANAGED_FLAGS = [
	"desktopEnabled",
	"mobileEnabled",
	"tabletEnabled",
	"consoleEnabled",
	"vrEnabled",
	"voiceChatEnabled",
] as const;

/** Key of an optional boolean managed field on {@link UniverseDesiredState}. */
export type UniverseManagedFlag = (typeof UNIVERSE_MANAGED_FLAGS)[number];

/**
 * Tuple of every social link field name on {@link UniverseDesiredState}.
 * Iterated by flatten, driver, and diff to handle the tri-state clearable
 * semantics uniformly across all seven fields.
 *
 * @since 0.1.0
 */
export const SOCIAL_LINK_FIELDS = [
	"discordSocialLink",
	"facebookSocialLink",
	"guildedSocialLink",
	"robloxGroupSocialLink",
	"twitchSocialLink",
	"twitterSocialLink",
	"youtubeSocialLink",
] as const;

/**
 * Union of the seven social link field names on {@link UniverseDesiredState}.
 *
 * @since 0.1.0
 */
export type SocialLinkField = (typeof SOCIAL_LINK_FIELDS)[number];

/**
 * Desired state for a developer product, the consumable a player can buy via
 * `MarketplaceService:PromptProductPurchase`.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { asResourceKey, type DeveloperProductDesiredState } from "@bedrock-rbx/core";
 *
 * const product: DeveloperProductDesiredState = {
 *     description: "Stocks the player up with 1,000 premium gems.",
 *     key: asResourceKey("gem-pack"),
 *     kind: "developerProduct",
 *     name: "Gem Pack",
 *     price: 100,
 * };
 *
 * expect(product.kind).toBe("developerProduct");
 * expect(product.price).toBe(100);
 * ```
 */
export interface DeveloperProductDesiredState {
	/**
	 * User-supplied key; stable across deploys; used to correlate desired with
	 * current.
	 */
	readonly key: ResourceKey;
	/** User-facing developer product name as shown on the storefront. */
	readonly name: string;
	/** User-facing description shown on the developer product detail page. */
	readonly description: string;
	/**
	 * Locale-keyed icon paths declared on the authored config. Absent when
	 * the user did not declare an icon block. The Roblox developer-product
	 * API is monolingual, so only the `"en-us"` icon is ever uploaded; the
	 * map shape mirrors `GamePassDesiredState.icon` for cross-kind parity.
	 */
	readonly icon?: Record<"en-us", string>;
	/**
	 * SHA-256 digests of the local icon files keyed by the same locales as
	 * the icon map. The diff compares this map against the prior current
	 * state so the driver re-uploads only when a file's bytes change. Absent
	 * when `icon` is absent.
	 */
	readonly iconFileHashes?: Record<"en-us", Sha256Hex>;
	/**
	 * Whether Roblox managed pricing is enabled. Omitted historical state is
	 * treated as disabled; normalized desired state always sets this field.
	 * @since 0.4.0
	 */
	readonly isManagedPricingEnabled?: boolean;
	/** Discriminator tag for the `ResourceDesiredState` union. */
	readonly kind: "developerProduct";
	/** Transient previous key to adopt before diffing; never persisted. */
	readonly movedFrom?: string;
	/**
	 * Robux price. `undefined` means off-sale; removing the field from config
	 * takes the product off-sale on the next deploy, re-adding puts it back
	 * on sale.
	 */
	readonly price: number | undefined;
}

/**
 * Desired state for a badge, the award a place grants a player through
 * `BadgeService:AwardBadge`.
 *
 * @since 0.4.0
 *
 * @example
 *
 * ```ts
 * import { asResourceKey, asSha256Hex, type BadgeDesiredState } from "@bedrock-rbx/core";
 *
 * const badge: BadgeDesiredState = {
 *     description: "Win your first round.",
 *     enabled: true,
 *     icon: { "en-us": "assets/first-win.png" },
 *     iconFileHashes: {
 *         "en-us": asSha256Hex(
 *             "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *         ),
 *     },
 *     key: asResourceKey("first-win"),
 *     kind: "badge",
 *     name: "First Win",
 * };
 *
 * expect(badge.kind).toBe("badge");
 * ```
 */
export interface BadgeDesiredState {
	/**
	 * User-supplied key; stable across deploys; used to correlate desired with
	 * current.
	 */
	readonly key: ResourceKey;
	/** Badge name shown to players. */
	readonly name: string;
	/** Badge description shown to players. */
	readonly description: string;
	/** Whether the badge can be awarded. */
	readonly enabled: boolean;
	/**
	 * Locale-keyed icon paths declared on the authored config. Only the
	 * `"en-us"` icon is uploaded. Absent when the config declares no icon.
	 */
	readonly icon?: Record<"en-us", string>;
	/**
	 * SHA-256 digests of the local icon files keyed by the same locales as
	 * the icon map. Absent when `icon` is absent.
	 */
	readonly iconFileHashes?: Record<"en-us", Sha256Hex>;
	/** Discriminator tag for the `ResourceDesiredState` union. */
	readonly kind: "badge";
	/** Transient previous key to adopt before diffing; never persisted. */
	readonly movedFrom?: string;
}

/**
 * Discriminated union of every desired-state shape Bedrock manages.
 *
 * Extend by adding new members to this union; the mapped
 * `ResourceOutputsByKind` interface then forces a matching outputs entry for
 * the new kind at compile time.
 *
 * @since 0.1.0
 */
export type ResourceDesiredState =
	| BadgeDesiredState
	| DeveloperProductDesiredState
	| GamePassDesiredState
	| PlaceDesiredState
	| UniverseDesiredState;

/**
 * Roblox-returned identifiers produced by creating or updating a game pass.
 *
 * Distinct from `GamePassDesiredState.key`: the desired-state key is a
 * user-supplied handle, while these IDs are assigned by Roblox and
 * discovered only after the first successful API call.
 *
 * @since 0.1.0
 */
export interface GamePassOutputs {
	/** Primary Roblox asset ID for the game pass itself. */
	readonly assetId: RobloxAssetId;
	/**
	 * Locale-keyed Roblox-assigned image IDs for the game-pass icons. The
	 * Roblox game-pass API is monolingual, so the `"en-us"` entry is the
	 * only one ever populated; the map shape leaves room for translated
	 * icons should the API ever expose them.
	 */
	readonly iconAssetIds: Record<"en-us", RobloxAssetId>;
}

/**
 * Roblox-assigned identifiers produced by creating a badge. `badgeId` is
 * what `BadgeService:AwardBadge` accepts; `iconImageId` is the image asset
 * of the badge icon.
 *
 * @since 0.4.0
 */
export interface BadgeOutputs {
	/** Roblox-assigned badge ID; stable across re-deploys. */
	readonly badgeId: RobloxAssetId;
	/** Roblox image asset ID of the badge icon. */
	readonly iconImageId: RobloxAssetId;
}

/**
 * Roblox-returned identifiers produced by creating or updating a developer
 * product. `productId` is what `MarketplaceService:PromptProductPurchase`
 * accepts and is stable across re-deploys. `iconImageAssetId` is optional
 * because the wire returns it as nullable when no icon is uploaded. Create
 * populates it, and an update that re-uploads the icon reads it back.
 *
 * @since 0.1.0
 */
export interface DeveloperProductOutputs {
	/**
	 * Roblox asset ID of the uploaded icon image; `undefined` when no icon is
	 * uploaded.
	 */
	readonly iconImageAssetId?: RobloxAssetId | undefined;
	/** Roblox-assigned developer product ID; stable across re-deploys. */
	readonly productId: RobloxAssetId;
}

/**
 * Roblox-returned value produced by reconciling a universe. The root place
 * ID is server-authoritative: bedrock cannot set it directly, but records it
 * so a future places slice can cross-validate the declared start place.
 *
 * @since 0.1.0
 */
export interface UniverseOutputs {
	/**
	 * Locale-keyed image asset IDs of the experience icon. Absent while the
	 * universe has no managed icon.
	 * @since 0.5.2
	 */
	readonly iconAssetIds?: Record<"en-us", RobloxAssetId>;
	/**
	 * Start place that received the experience icon. When the live start
	 * place differs, the next deploy sets the icon on the new start place.
	 * @since 0.5.2
	 */
	readonly iconStartPlaceId?: RobloxAssetId;
	/** Server-assigned root place ID for the universe. */
	readonly rootPlaceId: RobloxAssetId;
	/**
	 * Roblox ID of a universe bedrock provisioned. Absent for an adopted
	 * universe, whose config names the ID.
	 * @since unreleased
	 */
	readonly universeId?: RobloxAssetId;
}

/**
 * String union of every discriminator tag in `ResourceDesiredState`.
 *
 * Derived from the union rather than hand-maintained so adding a new
 * `ResourceDesiredState` member automatically widens this type.
 *
 * @since 0.1.0
 */
export type ResourceKind = ResourceDesiredState["kind"];

/**
 * Per-kind outputs registry. Each `ResourceKind` must have a matching entry
 * or `ResourceOutputs<K>` is a compile error. Modelled as an interface (not a
 * type alias) so downstream packages can use declaration merging to register
 * outputs for new kinds without touching this module.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { asRobloxAssetId, type ResourceOutputsByKind } from "@bedrock-rbx/core";
 *
 * const outputs: ResourceOutputsByKind["gamePass"] = {
 *     assetId: asRobloxAssetId("9876543210"),
 *     iconAssetIds: { "en-us": asRobloxAssetId("1122334455") },
 * };
 *
 * expect(outputs.assetId).toBe("9876543210");
 * ```
 */
export interface ResourceOutputsByKind {
	/**
	 * Outputs returned by the Roblox API for a badge resource.
	 * @since 0.4.0
	 */
	badge: BadgeOutputs;
	/** Outputs returned by the Roblox API for a developer-product resource. */
	developerProduct: DeveloperProductOutputs;
	/** Outputs returned by the Roblox API for a game-pass resource. */
	gamePass: GamePassOutputs;
	/** Outputs returned by the Roblox API for a place publish. */
	place: PlaceOutputs;
	/** Outputs returned by the Roblox API for a universe reconcile. */
	universe: UniverseOutputs;
}

/**
 * Resolved outputs for a specific resource kind.
 *
 * @since 0.1.0
 *
 * @template K - The resource kind discriminator.
 */
export type ResourceOutputs<K extends ResourceKind> = ResourceOutputsByKind[K];

/**
 * Current (live) state for a resource kind.
 *
 * Composed from the matching desired-state shape plus a nested `outputs`
 * object carrying Roblox-assigned identifiers. The outer `K extends
 * ResourceKind` conditional distributes `K` across the union so the default
 * `ResourceCurrentState` resolves to a clean per-kind union rather than a
 * cross-product intersection of every kind's fields.
 *
 * The `outputs` sub-object stays nested (rather than flattening into the
 * top level) to mirror Mantle's `{ inputs, outputs }` state layout,
 * keeping migration copy clean.
 *
 * @since 0.1.0
 *
 * @template K - The resource kind discriminator. Defaults to the full
 * `ResourceKind` union for the broad form used in `ReadonlyArray`
 * collections.
 *
 * @example
 *
 * ```ts
 * import {
 *     asResourceKey,
 *     asRobloxAssetId,
 *     asSha256Hex,
 *     type ResourceCurrentState,
 * } from "@bedrock-rbx/core";
 *
 * const current: ResourceCurrentState<"gamePass"> = {
 *     description: "Grants VIP perks.",
 *     icon: { "en-us": "assets/vip-icon.png" },
 *     iconFileHashes: {
 *         "en-us": asSha256Hex(
 *             "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *         ),
 *     },
 *     key: asResourceKey("vip-pass"),
 *     kind: "gamePass",
 *     name: "VIP Pass",
 *     outputs: {
 *         assetId: asRobloxAssetId("9876543210"),
 *         iconAssetIds: { "en-us": asRobloxAssetId("1122334455") },
 *     },
 *     price: 500,
 * };
 *
 * expect(current.outputs.assetId).toBe("9876543210");
 * expect(current.kind).toBe("gamePass");
 * ```
 */
export type ResourceCurrentState<K extends ResourceKind = ResourceKind> = K extends ResourceKind
	? Prettify<
			Except<
				Extract<ResourceDesiredState, { kind: K }>,
				Extract<keyof Extract<ResourceDesiredState, { kind: K }>, "movedFrom">
			> & {
				readonly outputs: ResourceOutputs<K>;
			}
		>
	: never;

/**
 * Real (pre-redaction) display values for a single redacted resource,
 * persisted in a diff-ignored sibling of the state file so a codegen emitter
 * can recover the values bedrock hid behind placeholders. Only the redactable
 * scalar fields that actually diverge from the pushed placeholder are present;
 * a field whose real value equals what was pushed is omitted. `icon` is
 * intentionally absent: its actionable value is the asset ID in `outputs`
 * (never redacted), and the config path is useless to game source.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type { ResourceRealDisplay } from "@bedrock-rbx/core";
 *
 * const real: ResourceRealDisplay = {
 *     description: "Grants VIP perks.",
 *     name: "VIP Pass",
 *     price: 500,
 * };
 *
 * expect(real.name).toBe("VIP Pass");
 * ```
 */
export interface ResourceRealDisplay {
	/** Real name for a redacted `gamePass` or `developerProduct`. */
	readonly name?: string;
	/**
	 * Real description for a redacted `gamePass`, `developerProduct`, or
	 * `place`.
	 */
	readonly description?: string;
	/** Real display name for a redacted `place`. */
	readonly displayName?: string;
	/**
	 * Real Robux price for a redacted on-sale `gamePass` or
	 * `developerProduct`.
	 */
	readonly price?: number;
}

type Prettify<T> = { readonly [K in keyof T]: T[K] };

type WithOptionalSocialLinks = Readonly<Partial<Record<SocialLinkField, SocialLink | undefined>>>;

/**
 * Copy every social link field that is present as a key on `source`,
 * preserving the tri-state distinction between "key absent" (unmanaged,
 * omitted from result) and "key present with `undefined`" (cleared,
 * forwarded as-is). Shared by flatten, build-desired, and the universe
 * driver so all three layers propagate the same tri-state semantics.
 *
 * @param source - Object whose declared social link keys should be copied.
 * @returns Partial record containing only the social link keys present on
 *   `source`; absent keys stay absent.
 */
export function copyDeclaredSocialLinks(
	source: WithOptionalSocialLinks,
): Partial<Record<SocialLinkField, SocialLink | undefined>> {
	const copied: Partial<Record<SocialLinkField, SocialLink | undefined>> = {};
	for (const field of SOCIAL_LINK_FIELDS) {
		if (field in source) {
			copied[field] = source[field];
		}
	}

	return copied;
}

/**
 * Fixed stable key for the singleton universe resource. `flattenConfig`
 * stamps this onto the sole `UniverseDesiredInput` it emits; fixtures and
 * state adapters share the constant so the invariant is encoded once.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { UNIVERSE_SINGLETON_KEY } from "@bedrock-rbx/core";
 *
 * expect(UNIVERSE_SINGLETON_KEY).toBe("main");
 * ```
 */
// eslint-disable-next-line flawless/no-redundant-type-annotation -- isolatedDeclarations requires the annotation on an exported call result
export const UNIVERSE_SINGLETON_KEY: ResourceKey = asResourceKey("main");
