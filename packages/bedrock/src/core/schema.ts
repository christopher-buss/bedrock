/* eslint-disable max-lines -- centralized public-API schema; growing the surface here is expected. */
import type { Result } from "@bedrock-rbx/ocale";
import type { SocialLink } from "@bedrock-rbx/ocale/universes";

import { ArkErrors, type, type Type } from "arktype";
import type { Except } from "type-fest";

import { RESOURCE_KEY_PATTERN_SOURCE } from "../types/ids.ts";
import type { ConfigError, ConfigValidationIssue } from "./config-error.ts";
import { copyConfigInput } from "./copy-config-input.ts";
import { ENV_NAME_PATTERN_SOURCE } from "./environment.ts";
import { iconMap } from "./icons.ts";
import { none, type None, type ResolveNone } from "./none.ts";
import { EMPTY_PLUGIN_REGISTRY, type PluginRegistry } from "./plugin-registry.ts";
import type { StateBackendSchema } from "./plugin.ts";
import { UNIVERSE_REMOVAL_UNAVAILABLE } from "./retirement-refusals.ts";
import { collectManagedPricingIssues } from "./validate-managed-pricing.ts";
import { collectRetiredOverlayIssues } from "./validate-retired-overlays.ts";
import { collectStartPlaceIssues } from "./validate-start-place.ts";
import { collectUniverseIdIssues } from "./validate-universe-xor.ts";

/**
 * What an unresolved orphan does: `"error"` rejects the run before any
 * operation; `"retire"` retires it as if it were marked `retired: true`.
 *
 * @since 0.4.0
 */
export type OrphanPolicy = "error" | "retire";

/**
 * Per-field redaction override for a game-pass entry. Each supplied field
 * replaces the matching bedrock-supplied placeholder; omitted fields fall
 * through to the placeholder defaults. The object form implies redaction
 * is enabled, so authors who want only defaults should write
 * `redacted: true` instead of an empty object.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type { GamePassEntry, RedactedGamePassOverride } from "@bedrock-rbx/core/config";
 *
 * const override: RedactedGamePassOverride = { name: "Closed Beta", price: 500 };
 *
 * const entry: GamePassEntry = {
 *     name: "VIP Pass",
 *     description: "Grants VIP perks.",
 *     icon: { "en-us": "assets/vip.png" },
 *     price: 1500,
 *     redacted: override,
 * };
 *
 * expect(entry.redacted).toStrictEqual({ name: "Closed Beta", price: 500 });
 * ```
 */
export interface RedactedGamePassOverride {
	/** Override name; falls through to the bedrock default when omitted. */
	name?: string;
	/**
	 * Override description; falls through to the bedrock default when omitted.
	 */
	description?: string;
	/**
	 * Override icon path; falls through to the embedded placeholder when
	 * omitted.
	 */
	icon?: Record<"en-us", string>;
	/**
	 * Override Robux price; falls through to the bedrock default (`99999`)
	 * when omitted. Ignored when the entry's `price` is `undefined` so an
	 * off-sale pass stays off-sale through redaction.
	 */
	price?: number;
}

/**
 * Per-field redaction override for a place entry. Each supplied field
 * replaces the matching bedrock-supplied placeholder; omitted `description`
 * falls through to the placeholder default. `displayName` has no
 * placeholder default; an omitted `displayName` preserves the real value
 * declared on the entry. The object form implies redaction is enabled, so
 * authors who want only the description default should write
 * `redacted: true` instead of an empty object.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type { PlaceEntry, RedactedPlaceOverride } from "@bedrock-rbx/core/config";
 *
 * const override: RedactedPlaceOverride = { displayName: "Hidden Project" };
 *
 * const entry: PlaceEntry = {
 *     description: "The lobby place.",
 *     displayName: "Start Place",
 *     filePath: "places/start.rbxl",
 *     redacted: override,
 * };
 *
 * expect(entry.redacted).toStrictEqual({ displayName: "Hidden Project" });
 * ```
 */
export interface RedactedPlaceOverride {
	/**
	 * Override description; falls through to the bedrock default when omitted.
	 */
	description?: string;
	/**
	 * Override display name; preserves the real entry value when omitted (no
	 * default).
	 */
	displayName?: string;
	/**
	 * Override placeholder icon path for a place that declares `icon`; falls
	 * through to the embedded placeholder when omitted. A place without
	 * `icon` keeps its live icon unmanaged.
	 * @since 0.5.2
	 */
	icon?: Record<"en-us", string>;
}

/**
 * Env-scoped redaction override that applies across every redactable kind in
 * a single environment. Each field is projected onto the kinds whose own
 * override type names it: `price` reaches passes and products; `name`
 * reaches passes, products, and badges; `description` and `icon` reach
 * passes, products, badges, and places; `displayName` reaches places. Fields
 * a kind does not recognize are silently ignored for that kind.
 *
 * Composes field-by-field with per-resource overrides at the root and inside
 * an env overlay; the most-specific layer wins per field. Boolean `true`
 * contributes no fields; `false` carves the resource out at its layer.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type { Config, RedactedEnvironmentOverride } from "@bedrock-rbx/core/config";
 *
 * const devRedaction: RedactedEnvironmentOverride = { price: 1 };
 *
 * const config: Config = {
 *     environments: { dev: { redacted: devRedaction } },
 *     passes: {
 *         "vip-pass": {
 *             name: "VIP Pass",
 *             description: "Grants VIP perks.",
 *             icon: { "en-us": "assets/vip.png" },
 *             price: 500,
 *         },
 *     },
 *     state: { backend: "gist", gistId: "abc123" },
 * };
 *
 * expect(config.environments["dev"]?.redacted).toStrictEqual({ price: 1 });
 * ```
 */
export interface RedactedEnvironmentOverride {
	/**
	 * Override name applied to every passes and products entry the env
	 * redacts.
	 */
	name?: string;
	/**
	 * Override description applied to every passes, products, and places entry
	 * the env redacts.
	 */
	description?: string;
	/**
	 * Override display name applied only to places (and universes, when their
	 * redaction lands).
	 */
	displayName?: string;
	/**
	 * Override icon path applied to every passes, products, and badges entry
	 * the env redacts, and to every places entry it redacts that declares
	 * `icon`.
	 */
	icon?: Record<"en-us", string>;
	/**
	 * Override Robux price applied to every on-sale passes and products entry
	 * the env redacts.
	 */
	price?: number;
}

/**
 * Body of a single entry in the `passes` collection. Keys in the parent
 * record are `ResourceKey`-shaped strings enforced at schema validation.
 *
 * @since 0.1.0
 */
export type GamePassEntry = GamePassEntryFields & ManagedPricing;

/**
 * Per-field redaction override for a badge entry. Each supplied field
 * replaces the matching bedrock-supplied placeholder; omitted fields fall
 * through to the placeholder defaults.
 *
 * @since 0.4.0
 */
export interface RedactedBadgeOverride {
	/** Override name; falls through to the bedrock default when omitted. */
	name?: string;
	/**
	 * Override description; falls through to the bedrock default when omitted.
	 */
	description?: string;
	/**
	 * Override icon path; falls through to the embedded placeholder when
	 * omitted.
	 */
	icon?: Record<"en-us", string>;
}

/**
 * Body of a single entry in the `badges` collection. Keys in the parent
 * record are `ResourceKey`-shaped strings enforced at schema validation.
 *
 * @since 0.4.0
 *
 * @example
 *
 * ```ts
 * import type { BadgeEntry } from "@bedrock-rbx/core/config";
 *
 * const entry: BadgeEntry = {
 *     description: "Win your first round.",
 *     icon: { "en-us": "assets/first-win.png" },
 *     name: "First Win",
 * };
 *
 * expect(entry.enabled).toBeUndefined();
 * ```
 */
export interface BadgeEntry {
	/** Badge name shown to players. */
	name: string;
	/** Badge description shown to players. */
	description: string;
	/** Whether the badge can be awarded. Defaults to `true`. */
	enabled?: boolean;
	/**
	 * Locale-keyed icon path. Only the `"en-us"` key is accepted. Optional:
	 * a badge created without one gets the Roblox default badge icon.
	 */
	icon?: Record<"en-us", string>;
	/** Previous same-kind state key to adopt before diffing. */
	movedFrom?: string;
	/**
	 * Set to `true` to deploy this badge with bedrock-supplied placeholder
	 * content (default name, empty description, embedded placeholder icon)
	 * in place of the real values declared above. Set to a
	 * {@link RedactedBadgeOverride} to substitute selected placeholders with
	 * custom values; the object form implies redaction is enabled. Omit or
	 * set `false` to push the real values unchanged. Environment overlays
	 * accept the same shape and compose field-by-field with this layer.
	 */
	redacted?: boolean | RedactedBadgeOverride;
}

/**
 * Per-field redaction override for a developer-product entry. Each supplied
 * field replaces the matching bedrock-supplied placeholder; omitted fields
 * fall through to the placeholder defaults. The object form implies
 * redaction is enabled, so authors who want only defaults should write
 * `redacted: true` instead of an empty object.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type {
 *     DeveloperProductEntry,
 *     RedactedDeveloperProductOverride,
 * } from "@bedrock-rbx/core/config";
 *
 * const override: RedactedDeveloperProductOverride = {
 *     name: "Closed Beta Pack",
 *     price: 500,
 * };
 *
 * const entry: DeveloperProductEntry = {
 *     name: "Gem Pack",
 *     description: "Stocks the player up with 1,000 premium gems.",
 *     price: 1500,
 *     redacted: override,
 * };
 *
 * expect(entry.redacted).toStrictEqual({ name: "Closed Beta Pack", price: 500 });
 * ```
 */
export interface RedactedDeveloperProductOverride {
	/** Override name; falls through to the bedrock default when omitted. */
	name?: string;
	/**
	 * Override description; falls through to the bedrock default when omitted.
	 */
	description?: string;
	/**
	 * Override icon path; falls through to the embedded placeholder when
	 * omitted.
	 */
	icon?: Record<"en-us", string>;
	/**
	 * Override Robux price; falls through to the bedrock default (`99999`)
	 * when omitted. Ignored when the entry's `price` is `undefined` so an
	 * off-sale product stays off-sale through redaction.
	 */
	price?: number;
}

/**
 * Body of a single entry in the `products` collection. Keys in the parent
 * record are `ResourceKey`-shaped strings enforced at schema validation.
 *
 * @since 0.1.0
 */
export type DeveloperProductEntry = DeveloperProductEntryFields & ManagedPricing;

/**
 * Body of a single entry under the root `places` collection. Carries the
 * file-path environments share plus the optional Open-Cloud-supported
 * metadata fields. The Roblox `placeId` is environment-specific and lives
 * on each per-environment overlay so the same `.rbxl` file can publish to
 * different places across staging, production, and so on.
 *
 * Every field is optional: an entry that omits `filePath` declares a
 * config-only place whose metadata bedrock manages without publishing any
 * file. An Environment whose overlay names no `placeId` provisions the
 * place: the next deploy creates it from a template place.
 *
 * @since 0.1.0
 */
export interface PlaceEntry {
	/** User-facing description shown on the place's detail page. */
	description?: string;
	/** User-facing place name shown on the Roblox storefront. */
	displayName?: string;
	/**
	 * Path to the `.rbxl` or `.rbxlx` file; handed to `readFile` verbatim by
	 * `buildDesired`.
	 *
	 * Omit it to declare a **config-only** place: bedrock reconciles the
	 * metadata fields against the existing Roblox place and never reads or
	 * publishes a file. An environment overlay may supply a path the root
	 * entry omits, but cannot clear one the root entry declares.
	 */
	filePath?: string;
	/**
	 * Place icon: the locale-keyed image path of this place. Only the
	 * `"en-us"` key is accepted. When `universe.icon` is set, the start place
	 * shows the experience icon in place of this one. Omit to leave the live
	 * icon unmanaged, or write `none` to remove it.
	 *
	 * @since 0.5.2
	 */
	icon?: IconOrNone;
	/**
	 * Previous key of the same kind to adopt before diffing. Absent state in
	 * this environment is a no-op; occupied old and new keys are rejected.
	 * @since 0.4.0
	 */
	movedFrom?: string;
	/**
	 * Set to `true` to deploy this place with bedrock-supplied placeholder
	 * content (empty description) in place of the real values declared
	 * above. `displayName` is preserved by default because it surfaces in
	 * Roblox Studio's place picker and the Creator Hub experience list;
	 * authors who want full opacity write the object form
	 * {@link RedactedPlaceOverride} to substitute selected placeholders
	 * with custom values, including `displayName`. The object form
	 * implies redaction is enabled. Omit or set `false` to push the real
	 * values unchanged. Environment overlays accept the same shape and
	 * compose field-by-field with this layer.
	 */
	redacted?: boolean | RedactedPlaceOverride;
	/** Maximum players per server; positive integer. */
	serverSize?: number;
	/**
	 * Roblox ID of the place a provisioned place is copied from. The API key
	 * owner must own it, or it must be public. Defaults to Roblox's public
	 * Baseplate (`95206881`). Read only when bedrock creates the place;
	 * changing it later has no effect. On the `startPlace` of a provisioned
	 * universe it is the universe's template, and Roblox rejects a place the
	 * key owner owns there: use `filePath` to publish your own content.
	 *
	 * @since unreleased
	 */
	templatePlaceId?: string;
}

/**
 * Body of a places entry after `selectEnvironment` has merged the
 * matching per-environment overlay onto the root entry. `filePath` flows
 * from the root (or an overlay override) and stays absent for a
 * config-only place, `placeId` is supplied by the per-environment overlay,
 * and the optional metadata fields fall through from the root unless
 * overridden per-environment.
 *
 * A `placeId` adopts an existing Roblox place. Without one the place is
 * provisioned: bedrock creates it from `templatePlaceId` and records the
 * new ID in State.
 *
 * @since 0.1.0
 */
export interface ResolvedPlaceEntry {
	/** User-facing description shown on the place's detail page. */
	description?: string | undefined;
	/** User-facing place name shown on the Roblox storefront. */
	displayName?: string | undefined;
	/**
	 * Path to the `.rbxl` or `.rbxlx` file; handed to `readFile` verbatim by
	 * `buildDesired`. `undefined` for a config-only place; see
	 * {@link PlaceEntry.filePath}.
	 */
	filePath?: string | undefined;
	/**
	 * Locale-keyed place-icon paths; `undefined` once `none` removes the
	 * icon. See {@link PlaceEntry.icon}.
	 * @since 0.5.2
	 */
	icon?: Record<"en-us", string> | undefined;
	/**
	 * Previous key of the same kind to adopt before diffing. Absent state in
	 * this environment is a no-op; occupied old and new keys are rejected.
	 * @since 0.4.0
	 */
	movedFrom?: string;
	/**
	 * Existing Roblox place ID, or `undefined` for a place bedrock
	 * provisions.
	 */
	placeId?: string | undefined;
	/**
	 * Resolved redaction setting after merging the per-environment overlay
	 * onto the root entry. See {@link PlaceEntry.redacted} for the
	 * authored shape.
	 */
	redacted?: boolean | RedactedPlaceOverride | undefined;
	/** Maximum players per server; positive integer. */
	serverSize?: number | undefined;
	/**
	 * Template place a provisioned place is copied from. See
	 * {@link PlaceEntry.templatePlaceId}.
	 * @since unreleased
	 */
	templatePlaceId?: string | undefined;
}

/**
 * Body of the singleton `universe` block. Bedrock synthesizes the
 * `ResourceKey` (`"main"`) in `flattenConfig`, so user config supplies
 * the universe's identity plus any managed fields they want bedrock to
 * own. Fields omitted here remain unmanaged (the diff treats them as
 * non-drift and the driver omits them from the `updateMask`).
 *
 * A universe that names its `universeId` is adopted. Declare `universeId`
 * either here at the root (which applies to every environment) or under
 * each `environments[name].universe` overlay, but never both: the schema
 * rejects a config that sets it in both places. An environment whose
 * universe names no `universeId` provisions a new one on its next Deploy,
 * and must name the place entry that takes its root place in `startPlace`.
 *
 * @since 0.1.0
 */
export interface UniverseEntry {
	/**
	 * Whether console players can join; omit to leave unmanaged.
	 */
	consoleEnabled?: boolean;
	/**
	 * Whether desktop players can join; omit to leave unmanaged.
	 */
	desktopEnabled?: boolean;
	/**
	 * Discord social link; omit to leave the server value untouched, write
	 * `none` to clear it, or set a `SocialLink` to update it.
	 */
	discordSocialLink?: SocialLinkOrNone;
	/**
	 * Display name for the universe. Because Roblox derives this from
	 * the root place's name, the driver routes the update through
	 * `PlacesClient.update`; omit to leave unmanaged.
	 */
	displayName?: string;
	/**
	 * Facebook social link; omit to leave the server value untouched, write
	 * `none` to clear it, or set a `SocialLink` to update it.
	 */
	facebookSocialLink?: SocialLinkOrNone;
	/**
	 * Roblox group ID that must own the universe. Each Deploy reads the live
	 * owner and fails before any Operation when the universe belongs to
	 * another group or to a user. Bedrock never writes it to Roblox, so it is
	 * not a managed field. Omit to skip the ownership check.
	 *
	 * @since unreleased
	 */
	groupId?: string;
	/**
	 * Guilded social link; omit to leave the server value untouched, write
	 * `none` to clear it, or set a `SocialLink` to update it.
	 */
	guildedSocialLink?: SocialLinkOrNone;
	/**
	 * Experience icon: the locale-keyed image path players see for the whole
	 * experience. Only the `"en-us"` key is accepted. Bedrock sets it on the
	 * universe's live start place. Omit to leave the live icon unmanaged, or
	 * write `none` to remove it.
	 *
	 * @since 0.5.2
	 */
	icon?: IconOrNone;
	/**
	 * Whether mobile players can join; omit to leave unmanaged.
	 */
	mobileEnabled?: boolean;
	/**
	 * Private-server price in Robux. Write `none` to disable private
	 * servers (cancels active subscriptions); omit to leave the server value
	 * untouched.
	 */
	privateServerPriceRobux?: PriceOrNone;
	/**
	 * Roblox Group social link; omit to leave the server value untouched,
	 * write `none` to clear it, or set a `SocialLink` to update it.
	 */
	robloxGroupSocialLink?: SocialLinkOrNone;
	/**
	 * Key of the place entry that takes the root place of a universe bedrock
	 * provisions. Required when the universe names no `universeId`; the
	 * entry must exist in every environment that provisions the universe
	 * and cannot declare its own `placeId` there. The universe is created
	 * from that entry's `templatePlaceId`, or Roblox's Baseplate when it
	 * sets none; Roblox rejects a template the API key owner owns. Only read
	 * when the universe is created, so it is not a managed field.
	 *
	 * @since unreleased
	 */
	startPlace?: string;
	/**
	 * Whether tablet players can join; omit to leave unmanaged.
	 */
	tabletEnabled?: boolean;
	/**
	 * Twitch social link; omit to leave the server value untouched, write
	 * `none` to clear it, or set a `SocialLink` to update it.
	 */
	twitchSocialLink?: SocialLinkOrNone;
	/**
	 * Twitter social link; omit to leave the server value untouched, write
	 * `none` to clear it, or set a `SocialLink` to update it.
	 */
	twitterSocialLink?: SocialLinkOrNone;
	/**
	 * Existing Roblox universe ID to adopt. Authors may declare it here
	 * (root-authoritative, single universe) or on each
	 * `environments[name].universe` overlay (per-environment universes), but
	 * never both. Omit it to have bedrock provision the universe.
	 */
	universeId?: string;
	/** Public/private classification; omit to leave visibility unmanaged. */
	visibility?: "private" | "public";
	/**
	 * Whether voice chat is enabled; omit to leave unmanaged.
	 */
	voiceChatEnabled?: boolean;
	/**
	 * Whether VR players can join; omit to leave unmanaged.
	 */
	vrEnabled?: boolean;
	/**
	 * YouTube social link; omit to leave the server value untouched, write
	 * `none` to clear it, or set a `SocialLink` to update it.
	 */
	youtubeSocialLink?: SocialLinkOrNone;
}

/**
 * State configuration for the GitHub Gist backend. Holds the public gist
 * ID; the library reads the GitHub token from `BEDROCK_GITHUB_TOKEN` when
 * it default-constructs the adapter.
 *
 * @since 0.1.0
 */
export interface GistStateConfig {
	/** Discriminator selecting the gist adapter. */
	readonly backend: "gist";
	/** ID of an existing GitHub Gist that holds this project's state files. */
	readonly gistId: string;
	/**
	 * Whether a **Deploy** takes a hold on the **Environment** before
	 * applying anything. Defaults to on wherever the **Backend** offers
	 * exclusion; set it to `false` to deploy without one, which is for
	 * projects that serialize their deploys some other way. A **Backend**
	 * that offers no exclusion is unaffected by it.
	 */
	readonly locking?: boolean;
}

/**
 * `state` block naming a **Backend** core does not ship. The keys
 * alongside `backend` are whatever the plugin claiming that name declared,
 * so they are open here and validated against the plugin's own schema
 * fragment during config load.
 *
 * @since 0.2.0
 */
export interface PluginStateConfig {
	/** Name of the plugin-declared **Backend** to persist state through. */
	readonly backend: string & {};
	/**
	 * Whether a **Deploy** takes a hold on the **Environment** before
	 * applying anything. Defaults to on wherever the **Backend** offers
	 * exclusion; set it to `false` to deploy without one, which is for
	 * projects that serialize their deploys some other way. A **Backend**
	 * that offers no exclusion is unaffected by it.
	 */
	readonly locking?: boolean;
	/** Keys the plugin claiming this **Backend** declared. */
	readonly [key: string]: unknown;
}

/**
 * Tagged union describing where Bedrock persists its state. The `backend`
 * tag is `"gist" | (string & {})` so unknown names autocomplete the
 * builtins while permitting custom values for plugin scenarios. The
 * dispatch path inside `deploy()` rejects a name no loaded plugin claimed
 * with a typed `unsupportedBackend` error.
 *
 * @since 0.1.0
 */
export type StateConfig = GistStateConfig | PluginStateConfig;

/**
 * Every `state.backend` value core ships an adapter for. Widening this as
 * core gains a **Backend** is what forces the name to be claimed against
 * plugins, so a plugin cannot quietly take over a builtin.
 *
 * Internal: not re-exported from `src/index.ts`.
 */
export type BuiltinStateBackend = GistStateConfig["backend"];

/**
 * Retire a live resource with `true`, or leave it unchanged with `"untrack"`.
 * A marker replaces the entire resource entry.
 *
 * @since 0.4.0
 *
 * @example
 * ```ts
 * import type { RetiredEntry } from "@bedrock-rbx/core/config";
 * const entry: RetiredEntry = { retired: "untrack" };
 * expect(entry.retired).toBe("untrack");
 * ```
 */
export interface RetiredEntry {
	/**
	 * Hide the live resource, or explicitly stop tracking it without live
	 * changes.
	 */
	readonly retired: "untrack" | true;
}

/**
 * A live entry or an exclusive retirement marker.
 *
 * @template T - Live resource fields.
 */
export type ResourceEntry<T> = (RetiredEntry & { [Field in keyof T]?: never }) | T;

/**
 * Body of a single entry under `environments`. Per-environment overrides
 * narrow root-level settings for that environment without redefining
 * unrelated fields. Resource overlays (`passes`, `places`, `universe`)
 * derive their field shapes from the matching root entry types so adding
 * a field to a base entry surfaces on the overlay automatically.
 *
 * `placeId` on a `places` overlay adopts that environment's own Roblox
 * place; an overlay without it, or no overlay, provisions the place in
 * that environment. `universeId` is
 * optional on the `universe` overlay because authors may declare it
 * either at the root (root-authoritative) or per environment, but never
 * both: the schema enforces this XOR at validation time, attributing the
 * failure to the offending field's path.
 *
 * @since 0.1.0
 */
export interface EnvironmentEntry {
	/**
	 * Let a shortfall in the universe's free badge quota become
	 * **Deferred creates**: the badges that fit are created, in Key order,
	 * and the rest wait for a later Deploy. Without it, a shortfall refuses
	 * the Deploy. Accepted on an Environment only, never at the root.
	 *
	 * @since 0.4.0
	 */
	allowDeferredCreates?: boolean | undefined;
	/**
	 * Per-environment badge overlay. Every field is optional; missing
	 * fields fall through to the matching root `badges` entry at merge time.
	 * `importId` and `iconBaseline` are accepted here only, never on the root
	 * entry.
	 *
	 * @since 0.4.0
	 */
	badges?: Record<string, ResourceEntry<ImportFields & Partial<Except<BadgeEntry, "movedFrom">>>>;
	/**
	 * Human-readable label fed to the project-level
	 * {@link DisplayNamePrefixConfig.format | displayNamePrefix.format}
	 * template. An environment without a label (or with an empty string)
	 * is implicitly excluded from prefixing even when the project enables
	 * it.
	 */
	label?: string | undefined;
	/**
	 * Per-environment game-pass overlay. Every field is optional; missing
	 * fields fall through to the matching root `passes` entry at merge time.
	 *
	 * Game passes have no user-supplied identity key (Open Cloud mints the
	 * asset ID), so every entry field can be inherited. Managed pricing may
	 * inherit its required price from the root entry. The `redacted` field
	 * accepts the same shape it does at the root entry: a boolean toggle or a
	 * {@link RedactedGamePassOverride} carrying per-field overrides for this
	 * resource in this environment. `importId` and `iconBaseline` are accepted
	 * here only, never on the root entry.
	 */
	passes?: Record<
		string,
		ResourceEntry<ImportFields & Partial<Except<GamePassEntryFields, "movedFrom">>>
	>;
	/**
	 * Who pays for **Paid creates**. `"user"` makes the API key owner pay with
	 * personal Robux, also on a group-owned universe. Absent, the universe
	 * owner pays: the user for a user-owned universe, group funds for a
	 * group-owned one. Accepted on an Environment only, never at the root.
	 *
	 * @since 0.5.0
	 */
	paymentSource?: "user" | undefined;
	/**
	 * Per-environment places overlay. `placeId` adopts an existing place;
	 * omit it to provision the place in this environment. Other fields
	 * fall through to the matching root `places` entry when omitted.
	 */
	places?: Record<
		string,
		ResourceEntry<Partial<Except<PlaceEntry, "movedFrom"> & { placeId: string }>>
	>;
	/**
	 * Per-environment developer-product overlay. Every field is optional;
	 * missing fields fall through to the matching root `products` entry at
	 * merge time. Mirrors the `passes` shape because developer products
	 * also have no user-supplied identity key (Open Cloud mints the
	 * `productId`). The `redacted` field accepts the same shape it does
	 * at the root entry: a boolean toggle or a
	 * {@link RedactedDeveloperProductOverride} carrying per-field
	 * overrides for this resource in this environment. `importId` and
	 * `iconBaseline` are accepted here only, never on the root entry.
	 */
	products?: Record<
		string,
		ResourceEntry<ImportFields & Partial<Except<DeveloperProductEntryFields, "movedFrom">>>
	>;
	/**
	 * Per-environment redaction layer. Accepts a boolean toggle or a
	 * {@link RedactedEnvironmentOverride} carrying cross-kind override
	 * fields. Per-resource `redacted` flags on the merged config take
	 * precedence per field; `false` at any layer carves out at that
	 * layer.
	 */
	redacted?: boolean | RedactedEnvironmentOverride | undefined;
	/**
	 * **Spend limit**: the most Robux one Deploy may spend on **Paid creates**,
	 * badge creates beyond the universe's free badge quota. Bedrock spends
	 * only when the run also gives spend approval (`allowSpend`); without it,
	 * or with a limit of `0`, no create is paid for. A non-negative integer,
	 * accepted on an Environment only, never at the root.
	 *
	 * @since 0.5.0
	 */
	spendLimit?: number | undefined;
	/** Per-environment state override; takes precedence over root `state`. */
	state?: StateConfig;
	/**
	 * Per-environment universe overlay. Every field is optional, including
	 * `universeId`: the schema-level XOR rule forbids `universeId` here when
	 * the root `universe` block declares one. Other fields fall through to
	 * the root `universe` block when omitted.
	 */
	universe?: Partial<UniverseEntry>;
}

/**
 * Body of the singleton `universe` block after `selectEnvironment` has
 * merged a per-environment overlay onto the root. `universeId` is present
 * for an adopted universe and absent for one bedrock provisions. A field
 * the config set to `none` carries `undefined` here, which the driver sends
 * as a clear.
 *
 * @since 0.1.0
 */
export interface ResolvedUniverseEntry extends ResolveNone<
	Pick<UniverseEntry, Exclude<keyof UniverseEntry, "universeId">>
> {
	/**
	 * Roblox universe ID, resolved from the root or per-environment overlay.
	 * Absent when bedrock provisions the universe.
	 */
	universeId?: string | undefined;
}

/**
 * Body of a game-pass entry after `selectEnvironment` has merged the
 * environment overlay onto the root. A `price` the config set to
 * `none` carries `undefined` here, which means off sale.
 *
 * @since 0.4.0
 */
export type ResolvedGamePassEntry = ResolveNone<GamePassEntryFields>;

/**
 * Body of a developer-product entry after `selectEnvironment` has merged
 * the environment overlay onto the root. A `price` the config set to
 * `none` carries `undefined` here, which means off sale.
 *
 * @since 0.4.0
 */
export type ResolvedDeveloperProductEntry = ResolveNone<DeveloperProductEntryFields>;

/**
 * Per-kind entry registry. Each `ResourceKind` must have a matching entry
 * type or `ResourceEntryByKind[K]` is a compile error. Modelled as an
 * interface (not a type alias) so downstream resource kinds can declare
 * their entry type alongside the kind's other domain types without
 * touching this module.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type { ResourceEntryByKind } from "@bedrock-rbx/core/config";
 *
 * const entry: ResourceEntryByKind["gamePass"] = {
 *     description: "Grants VIP perks.",
 *     icon: { "en-us": "assets/vip-icon.png" },
 *     name: "VIP Pass",
 *     price: 500,
 * };
 *
 * expect(entry.name).toBe("VIP Pass");
 * ```
 */
export interface ResourceEntryByKind {
	/**
	 * Post-merge entry body for a badge resource.
	 * @since 0.4.0
	 */
	badge: BadgeEntry;
	/** Post-merge entry body for a developer-product resource. */
	developerProduct: ResolvedDeveloperProductEntry;
	/** Post-merge entry body for a game-pass resource. */
	gamePass: ResolvedGamePassEntry;
	/** Post-merge entry body for a place resource (root + env overlay). */
	place: ResolvedPlaceEntry;
	/** Post-merge entry body for a universe resource. */
	universe: ResolvedUniverseEntry;
}

/**
 * Project-level prefixing policy for universe and place display names.
 * Each environment's `label` flows through `format` to render a prefix
 * that `selectEnvironment` prepends to every declared display name.
 *
 * Defaults: `enabled` is `true`; `format` is `"[{LABEL}] "`.
 *
 * @since 0.1.0
 */
export interface DisplayNamePrefixConfig {
	/**
	 * Whether the project applies environment-label prefixing. Treat
	 * `undefined` as enabled; set `false` to opt out across the project.
	 */
	enabled?: boolean | undefined;
	/**
	 * Template string applied to each environment's `label`. Placeholders:
	 *
	 * - `{label}`: label as written.
	 * - `{LABEL}`: upper-cased label.
	 * - `{Label}`: capitalized label (first character upper, rest as
	 *   written).
	 *
	 * Any other characters in the template flow through verbatim. The
	 * rendered string is prepended to each declared `displayName`.
	 */
	format?: string | undefined;
}

/**
 * Opt-in code-generation policy. When `enabled`, `deploy` assembles the
 * current state of every declared environment after the new state is
 * written and hands it to the caller-supplied emitter, writing the returned
 * files under `output`. Codegen runs whenever the state write succeeds —
 * including after a partial apply failure, in which case it emits only the
 * keys that resolved while `deploy` still returns `applyFailed`. Absent or
 * `enabled: false` keeps Mantle-parity behaviour (state only; consumption is
 * the user's problem).
 *
 * The emitter itself is supplied programmatically through `DeployOptions`,
 * not here: an emitter is arbitrary code, so it cannot round-trip through a
 * YAML/JSON config. This section carries only the declarative switch and the
 * output location.
 *
 * @since 0.1.0
 */
export interface CodegenConfig {
	/**
	 * Whether codegen runs once the deploy's state write succeeds. Treat
	 * `undefined` as disabled; set `true` to opt in.
	 */
	enabled?: boolean | undefined;
	/**
	 * Directory the generated files are written under, resolved relative to
	 * the working directory. Each emitted file's path is joined onto this
	 * base. Used by the default node-fs writer; ignored when a writer is
	 * injected through `DeployOptions`. Defaults to `.bedrock/generated`
	 * whenever codegen is enabled and no writer is injected — including when
	 * a custom `emit` override is supplied — so a directory is only required
	 * to override that default.
	 */
	output?: string | undefined;
	/**
	 * Whether the default emitter also writes a `resources.d.ts` declaration
	 * beside the Luau module so roblox-ts consumers get type-safety over the
	 * same constants. Treat `undefined` as `false`. Ignored when a custom
	 * `emit` override is supplied through `DeployOptions`.
	 */
	typeDeclarations?: boolean | undefined;
}

/**
 * Helper that produces a shallow `Omit<T, K>` without using TypeScript's
 * built-in `Omit` (deprecated under the project's lint rules because of
 * its lossy interaction with mapped types).
 *
 * @template T - Source type to project keys away from.
 * @template Key - Key (or union of keys) on `T` to remove.
 */
export type WithoutKey<T, Key extends keyof T> = Pick<T, Exclude<keyof T, Key>>;

/**
 * Per-environment universe overlay shape that prevents `universeId` from
 * being redeclared alongside a root-authoritative `universeId`.
 * Used by {@link ConfigRootUniverseId}: when the root universe block
 * declares `universeId`, no per-env overlay may redeclare it. Setting
 * `universeId` here produces a descriptive type error pointing at this
 * field rather than the opaque `never` message.
 *
 * @since 0.1.0
 */
export type UniverseOverlayWithoutId = Partial<WithoutKey<UniverseEntry, "universeId">> & {
	universeId?: "universeId is already declared on the root universe block; remove it from this environment overlay, or remove it from root and declare it on every environment overlay instead" & {
		readonly errorBrand: never;
	};
};

/**
 * Per-environment universe overlay shape that may carry its own
 * `universeId`. Used by {@link ConfigEnvironmentUniverseId}: when the root
 * universe block does not declare `universeId`, an env overlay with one
 * adopts that universe, and an env overlay without one provisions a new
 * universe.
 *
 * @since 0.1.0
 */
export type UniverseOverlayWithId = Partial<WithoutKey<UniverseEntry, "universeId">> & {
	universeId?: string;
};

/**
 * Variant of `Config` where the root `universe` block declares
 * `universeId`. Per-environment universe overlays may carry shared
 * fields (device flags, social links, display name) but cannot
 * redeclare `universeId`; the schema rejects any env overlay that
 * does. The runtime `selectEnvironment` merges shared-field overlays
 * onto the root and inherits `universeId` from the root unchanged.
 *
 * @since 0.1.0
 */
export type ConfigRootUniverseId = ConfigBase & {
	/**
	 * Per-environment overrides keyed by environment name. Required and
	 * non-empty; environment names match `[A-Za-z0-9_-]{1,64}`. Each env
	 * entry's `universe` overlay forbids `universeId` because the root
	 * declares it.
	 */
	environments: Record<
		string,
		WithoutKey<EnvironmentEntry, "universe"> & { universe?: UniverseOverlayWithoutId }
	>;
	/**
	 * Singleton universe block declaring the Roblox universe bedrock
	 * manages. `universeId` is required in this variant because no
	 * per-environment overlay may supply one.
	 */
	universe?: UniverseEntry & { universeId: string };
};

/**
 * Variant of `Config` where the root `universe` block omits
 * `universeId`. An env whose merged universe has a `universeId` adopts
 * it; one without provisions a new universe; an env with neither a root
 * nor an overlay `universe` block deploys no universe at all. The root may
 * still carry shared fields (device flags, social links, display name,
 * icon) which `selectEnvironment` merges onto each env's overlay at
 * resolution time.
 *
 * @since 0.1.0
 */
export type ConfigEnvironmentUniverseId = ConfigBase & {
	/**
	 * Per-environment overrides keyed by environment name. Required and
	 * non-empty; environment names match `[A-Za-z0-9_-]{1,64}`. An env
	 * `universe` overlay may name its own `universeId` because the root
	 * universe block does not provide one.
	 */
	environments: Record<
		string,
		WithoutKey<EnvironmentEntry, "universe"> & { universe?: UniverseOverlayWithId }
	>;
	/**
	 * Singleton universe block declaring the Roblox universe bedrock
	 * manages. `universeId` is not permitted here in this variant because
	 * every environment supplies its own; setting it produces a descriptive
	 * type error rather than the opaque `never` message.
	 */
	universe?: WithoutKey<UniverseEntry, "universeId"> & {
		universeId?: "universeId is already declared per environment; remove it from the root universe block, or remove it from every environment overlay and declare it here instead" & {
			readonly errorBrand: never;
		};
	};
};

/**
 * Validated project config as accepted by `loadConfig`. Plain mutable so
 * users can adjust fields in a long-running script before deploying.
 *
 * Discriminated union over the location of `universeId`: it lives at the root
 * universe block ({@link ConfigRootUniverseId}) or on every environment
 * universe overlay ({@link ConfigEnvironmentUniverseId}), but never both. The
 * TypeScript types reject the both-set case at compile time, and the arktype
 * runtime narrow rejects every offending field path at `validateConfig` time.
 * State must be configured at the root or under every entry of `environments`;
 * `resolveStateConfig` surfaces the missing case at the deploy boundary as
 * `stateNotConfigured`.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import type { Config } from "@bedrock-rbx/core/config";
 *
 * const config: Config = {
 *     environments: { production: {} },
 *     state: { backend: "gist", gistId: "abc123def456" },
 *     passes: {
 *         "vip-pass": {
 *             description: "Grants VIP perks.",
 *             icon: { "en-us": "assets/vip-icon.png" },
 *             name: "VIP Pass",
 *             price: 500,
 *         },
 *     },
 * };
 *
 * expect(config.passes!["vip-pass"]!.name).toBe("VIP Pass");
 * ```
 */
export type Config = ConfigEnvironmentUniverseId | ConfigRootUniverseId;

/**
 * Project config after `selectEnvironment` has merged a single
 * environment's overlays onto the root. The shape mirrors `Config`
 * except `places` carries `ResolvedPlaceEntry` (`placeId` present for an
 * adopted place and absent for a provisioned one, with `filePath` present
 * only for a file-backed place). Downstream consumers
 * (`flattenConfig`, `buildDefaultRegistry`, the deploy pipeline) accept
 * this shape rather than `Config` so the post-merge invariant is visible
 * in the type system.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { selectEnvironment, type ResolvedConfig } from "@bedrock-rbx/core";
 * import type { Config } from "@bedrock-rbx/core/config";
 *
 * const config: Config = {
 *     environments: {
 *         production: { places: { "start-place": { placeId: "4711" } } },
 *     },
 *     places: { "start-place": { filePath: "places/start.rbxl" } },
 *     state: { backend: "gist", gistId: "abc" },
 * };
 *
 * const result = selectEnvironment(config, "production");
 * expect(result.success).toBeTrue();
 * if (result.success) {
 *     const resolved: ResolvedConfig = result.data;
 *     expect(resolved.places?.["start-place"]?.placeId).toBe("4711");
 * }
 * ```
 */
export interface ResolvedConfig extends Pick<
	ConfigBase,
	Exclude<keyof ConfigBase, "badges" | "passes" | "places" | "products">
> {
	/**
	 * Keyed-map collection of resolved badge entries.
	 * @since 0.4.0
	 */
	badges?: Record<string, ResourceEntry<BadgeEntry>>;
	/**
	 * Per-environment overrides preserved from the source `Config`.
	 * Carried for downstream context; `selectEnvironment` does not read
	 * other environments after resolving the requested one.
	 */
	environments: Record<string, EnvironmentEntry>;
	/** Keyed-map collection of resolved game-pass entries. */
	passes?: Record<string, ResourceEntry<ResolvedGamePassEntry>>;
	/**
	 * Keyed-map collection of resolved place entries; `placeId` is present
	 * on the adopted ones, `filePath` only on the file-backed ones.
	 */
	places?: Record<string, ResourceEntry<ResolvedPlaceEntry>>;
	/** Keyed-map collection of resolved developer-product entries. */
	products?: Record<string, ResourceEntry<ResolvedDeveloperProductEntry>>;
	/**
	 * Singleton universe block after `selectEnvironment` has resolved the
	 * XOR between root and per-environment `universeId`. `universeId` is
	 * absent when bedrock provisions the universe.
	 */
	universe?: ResolvedUniverseEntry;
}

/** Robux price, or `none` to turn the price off. */
type PriceOrNone = None | number;

/** Shared pass fields, before the managed-pricing price requirement. */
interface GamePassEntryFields {
	/** Name shown on the Roblox storefront. */
	name: string;
	/** Description shown on the game-pass detail page. */
	description: string;
	/**
	 * Locale-keyed icon path. The Roblox game-pass API is monolingual, so
	 * only the `"en-us"` key is accepted; the map shape leaves room for
	 * translated icons should the API ever expose them. Optional: a game
	 * pass created without one gets the Roblox default icon.
	 */
	icon?: Record<"en-us", string>;
	/**
	 * Managed pricing defaults to off; enabling it requires a price.
	 *
	 * @since 0.4.0
	 */
	isManagedPricingEnabled?: boolean;
	/**
	 * Previous same-kind state key to adopt before diffing.
	 *
	 * @since 0.4.0
	 */
	movedFrom?: string;
	/**
	 * Robux price. Omit it or write `none` for an off-sale pass. In an
	 * environment overlay, `none` takes an inherited price off sale.
	 */
	price?: PriceOrNone;
	/**
	 * Set to `true` to deploy this pass with bedrock-supplied placeholder
	 * content (default name, empty description, embedded placeholder icon,
	 * price `99999` Robux when the entry is on-sale) in place of the real
	 * values declared above. Off-sale passes (`price` omitted) stay off-sale.
	 * Set to a {@link RedactedGamePassOverride} to substitute selected
	 * placeholders with custom values while leaving the rest at bedrock
	 * defaults; the object form implies redaction is enabled. Omit or set
	 * `false` to push the real values unchanged. Environment overlays accept
	 * the same shape and compose field-by-field with this layer.
	 */
	redacted?: boolean | RedactedGamePassOverride;
}

/** Enabling managed pricing requires an authored Robux price. */
type ManagedPricing =
	| { isManagedPricingEnabled: true; price: number }
	| { isManagedPricingEnabled?: false; price?: PriceOrNone };

/** Shared product fields, before the managed-pricing price requirement. */
interface DeveloperProductEntryFields {
	/** Name shown on the Roblox storefront. */
	name: string;
	/** Description shown on the developer-product detail page. */
	description: string;
	/**
	 * Locale-keyed icon path. Mirrors `GamePassEntry.icon`; the Roblox
	 * developer-product API is monolingual, so only the `"en-us"` key is
	 * accepted.
	 */
	icon?: Record<"en-us", string>;
	/**
	 * Managed pricing defaults to off; enabling it requires a price.
	 *
	 * @since 0.4.0
	 */
	isManagedPricingEnabled?: boolean;
	/**
	 * Previous same-kind state key to adopt before diffing.
	 *
	 * @since 0.4.0
	 */
	movedFrom?: string;
	/**
	 * Robux price. Omit it or write `none` for an off-sale product;
	 * re-adding a price puts the product back on sale on the next deploy. In
	 * an environment overlay, `none` takes an inherited price off sale.
	 */
	price?: PriceOrNone;
	/**
	 * Set to `true` to deploy this product with bedrock-supplied placeholder
	 * content (default name, empty description, embedded placeholder icon,
	 * price `99999` Robux when the entry is on-sale) in place of the real
	 * values declared above. Off-sale products (`price` omitted) stay
	 * off-sale. Set to a {@link RedactedDeveloperProductOverride} to
	 * substitute selected placeholders with custom values while leaving the
	 * rest at bedrock defaults; the object form implies redaction is enabled.
	 * Omit or set `false` to push the real values unchanged. Environment
	 * overlays accept the same shape and compose field-by-field with this
	 * layer.
	 */
	redacted?: boolean | RedactedDeveloperProductOverride;
}

/** Locale-keyed icon path, or `none` to remove the icon. */
type IconOrNone = None | Record<"en-us", string>;

/** Social link, or `none` to clear it. */
type SocialLinkOrNone = None | SocialLink;

/**
 * Environment-only fields that record an existing live item as this entry's
 * Current state on the next `diff` or `deploy`, instead of creating it.
 */
interface ImportFields {
	/**
	 * Set to `"accept-local-file"` to record the hash of the entry's local
	 * icon file as the imported item's icon, without uploading it. The file
	 * is the author's claim of the live icon, not a verified copy.
	 *
	 * @since 0.5.0
	 */
	iconBaseline?: "accept-local-file";
	/**
	 * Roblox id of an existing item in this Environment's universe. The next
	 * run records it as this Key's Current state, then plans any difference
	 * from config as an update. Remove the line once every run has recorded it.
	 *
	 * @since 0.5.0
	 */
	importId?: string;
}

/**
 * Fields shared by every {@link Config} variant. The discriminated
 * `Config` union narrows `universe` and `environments` to enforce the
 * `universeId` XOR rule between the root and per-environment overlays;
 * everything else lives here.
 */
interface ConfigBase {
	/**
	 * Keyed-map collection of badge entries by user-supplied ResourceKey.
	 *
	 * @since 0.4.0
	 */
	badges?: Record<string, ResourceEntry<BadgeEntry>>;
	/** Opt-in code-generation policy; omitted keeps Mantle-parity behaviour. */
	codegen?: CodegenConfig;
	/**
	 * Project-level prefixing of universe and place display names with the
	 * environment label. Default behaviour (when omitted) is enabled with a
	 * `"[{LABEL}] "` template; set `enabled: false` to opt out, or set
	 * `format` to a custom template.
	 */
	displayNamePrefix?: DisplayNamePrefixConfig;
	/** Reserved at the root for c12's config layering / overlay work. */
	extends?: unknown;
	/**
	 * Policy for resources present only in state, after resolving renames.
	 * Defaults to `"error"`; `"retire"` hides them and drops their state only
	 * after successful retirement. Universe and root-place protections apply.
	 *
	 * @since 0.4.0
	 */
	orphans?: OrphanPolicy;
	/**
	 * Keyed-map collection of game-pass entries by user-supplied ResourceKey.
	 */
	passes?: Record<string, ResourceEntry<GamePassEntry>>;
	/** Keyed-map collection of place entries by user-supplied ResourceKey. */
	places?: Record<string, ResourceEntry<PlaceEntry>>;
	/**
	 * Module specifiers of the plugins this project uses. Each is imported
	 * while the config loads, before the rest of the config is validated, so
	 * a plugin failing to import fails the load rather than surfacing later.
	 *
	 * A specifier resolves from the directory holding this config file, so
	 * a package name finds a plugin the project installed, and a relative
	 * path finds one kept alongside the config.
	 *
	 * A config authored in TypeScript may list the plugin itself, which is
	 * what types its `state` block from what that plugin declares. That
	 * form is accepted by `defineConfig`; by the time a config reaches
	 * here every entry is a string, since a plugin listed by value is
	 * recorded under the name it declares.
	 */
	plugins?: ReadonlyArray<string>;
	/**
	 * Keyed-map collection of developer-product entries by user-supplied
	 * ResourceKey.
	 */
	products?: Record<string, ResourceEntry<DeveloperProductEntry>>;
	/**
	 * Where Bedrock persists state for this project; required at deploy time.
	 */
	state?: StateConfig;
}

/**
 * Narrow a `StateConfig` to the `GistStateConfig` arm. The `(string & {})`
 * autocomplete idiom prevents TypeScript from narrowing on
 * `backend === "gist"` alone, so dispatch sites use this guard to
 * preserve the `gistId` field shape.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { isGistStateConfig } from "@bedrock-rbx/core";
 * import type { StateConfig } from "@bedrock-rbx/core/config";
 *
 * const config: StateConfig = { backend: "gist", gistId: "abc" };
 *
 * expect(isGistStateConfig(config)).toBeTrue();
 * if (isGistStateConfig(config)) {
 *     expect(config.gistId).toBe("abc");
 * }
 * ```
 *
 * @param config - Resolved state config to inspect.
 * @returns `true` when `config.backend === "gist"`; otherwise `false`.
 */
export function isGistStateConfig(config: StateConfig): config is GistStateConfig {
	return config.backend === "gist";
}

const OPTIONAL_BOOLEAN = "boolean | undefined";

const OPTIONAL_STRING = "string | undefined";

const REDACTED_KEY = "redacted?";

const NON_EMPTY_OVERRIDE_MESSAGE =
	"a non-empty override object; use `redacted: true` for default placeholders";

/**
 * Shared arktype constraint for any optional positive-integer field.
 * Reused by per-kind entry schemas so positive-integer fields validate
 * identically.
 */
export const OPTIONAL_POSITIVE_INTEGER = "(number.integer >= 1) | undefined";

/**
 * Shared arktype constraint for any optional Robux-price field. The schema
 * rejects negatives, fractional values, `NaN`, and `Infinity` at config
 * validation time so a malformed price surfaces with a path attributing the
 * failure to the offending field, rather than slipping through to the
 * Roblox API and surfacing as an opaque error at apply time. Per-kind entry
 * schemas reuse this constant so all Robux-price fields validate
 * identically.
 */
export const OPTIONAL_ROBUX_PRICE = "number.integer >= 0 | undefined";

/**
 * Robux price that also accepts the `none` sentinel, for the price
 * fields where "off" is a real state on Roblox.
 */
/** Robux price on a redacted override, where a present key needs a value. */
const ROBUX_PRICE = "number.integer >= 0";

const ROBUX_PRICE_OR_NONE = type(ROBUX_PRICE).or(type.unit(none));

/** Positive integer on a resource field, where a present key needs a value. */
const POSITIVE_INTEGER = "number.integer >= 1";

/**
 * Free-text resource field. Rejects the `none` sentinel, which only
 * the price and social-link fields accept, so a config that writes it here
 * fails instead of setting the literal text.
 */
const TEXT_NOT_NONE = type("string").narrow((value, ctx) => {
	return (
		value !== none || ctx.mustBe(`text other than ${none}, which this field does not accept`)
	);
});

const gamePassRedactedOverride = type({
	"description?": TEXT_NOT_NONE,
	"icon?": iconMap,
	"name?": TEXT_NOT_NONE,
	"price?": ROBUX_PRICE,
})
	.onUndeclaredKey("reject")
	.narrow((value, ctx) => {
		if (Object.keys(value).length === 0) {
			return ctx.mustBe(NON_EMPTY_OVERRIDE_MESSAGE);
		}

		return true;
	});

const gamePassRedacted = gamePassRedactedOverride.or("boolean");

const badgeRedactedOverride = type({
	"description?": TEXT_NOT_NONE,
	"icon?": iconMap,
	"name?": TEXT_NOT_NONE,
})
	.onUndeclaredKey("reject")
	.narrow((value, ctx) => {
		if (Object.keys(value).length === 0) {
			return ctx.mustBe(NON_EMPTY_OVERRIDE_MESSAGE);
		}

		return true;
	});

const badgeRedacted = badgeRedactedOverride.or("boolean");

const placeRedactedOverride = type({
	"description?": TEXT_NOT_NONE,
	"displayName?": TEXT_NOT_NONE,
	"icon?": iconMap,
})
	.onUndeclaredKey("reject")
	.narrow((value, ctx) => {
		if (Object.keys(value).length === 0) {
			return ctx.mustBe(NON_EMPTY_OVERRIDE_MESSAGE);
		}

		return true;
	});

const placeRedacted = placeRedactedOverride.or("boolean");

const productRedactedOverride = type({
	"description?": TEXT_NOT_NONE,
	"icon?": iconMap,
	"name?": TEXT_NOT_NONE,
	"price?": ROBUX_PRICE,
})
	.onUndeclaredKey("reject")
	.narrow((value, ctx) => {
		if (Object.keys(value).length === 0) {
			return ctx.mustBe(NON_EMPTY_OVERRIDE_MESSAGE);
		}

		return true;
	});

const productRedacted = productRedactedOverride.or("boolean");

const environmentRedactedOverride = type({
	"description?": TEXT_NOT_NONE,
	"displayName?": TEXT_NOT_NONE,
	"icon?": iconMap,
	"name?": TEXT_NOT_NONE,
	"price?": ROBUX_PRICE,
})
	.onUndeclaredKey("reject")
	.narrow((value, ctx) => {
		if (Object.keys(value).length === 0) {
			return ctx.mustBe(NON_EMPTY_OVERRIDE_MESSAGE);
		}

		return true;
	});

const environmentRedacted = environmentRedactedOverride.or(OPTIONAL_BOOLEAN);

// Resource-kind entry schemas. Adding a new kind is two additions:
// 1. Declare its entry schema and keyed-map collection below.
// 2. Reference that collection as an optional property on `rootSchema`.
// No existing entries change. The ResourceKey regex lives on the map key
// signature so invalid identifiers surface as schema failures pointing at
// the offending key, not as deferred errors downstream.
const retiredEntry = type({ retired: 'true | "untrack"' }).onUndeclaredKey("reject");

/**
 * Select the marker schema before validation so live-field errors retain
 * their individual paths instead of becoming an undifferentiated union error.
 *
 * @template T - Validated live resource fields.
 * @param live - The existing live-entry schema.
 * @returns An exclusive marker-or-live entry schema.
 */
function withRetired<T extends object>(live: Type<T>): Type<ResourceEntry<T>>;
/**
 * Validate the selected shape while retaining each original diagnostic.
 *
 * @param live - Live resource schema.
 * @returns The validated entry schema.
 */
function withRetired(live: Type): Type {
	return type("object").narrow((input, ctx) => {
		const validated = "retired" in input ? retiredEntry(input) : live(input);
		if (validated instanceof ArkErrors) {
			attributeIssues(ctx, [...validated]);
		}

		return true;
	});
}

/**
 * Schema for a field no entry may carry. Any value fails validation with
 * `message`.
 *
 * @param message - The issue every value fails with.
 * @returns A schema that rejects every value.
 */
function rejectedField(message: string): Type {
	return type("unknown").narrow((_value, ctx) => ctx.reject({ message }));
}

/**
 * Schema for an Environment-only import field written on a root entry. Any
 * value fails validation, and the issue says where the field belongs.
 *
 * @param field - Name of the Environment-only field.
 * @param collection - Collection the entry belongs to.
 * @returns A schema that rejects every value.
 */
function environmentOnlyField(field: string, collection: string): Type {
	return rejectedField(
		`${field} is accepted only on an Environment overlay entry: each Environment is one universe with its own ids. Move it under environments.<name>.${collection}.`,
	);
}

const gamePassEntry = type({
	"name": TEXT_NOT_NONE,
	"description": TEXT_NOT_NONE,
	"icon?": iconMap,
	"iconBaseline?": environmentOnlyField("iconBaseline", "passes"),
	"importId?": environmentOnlyField("importId", "passes"),
	"isManagedPricingEnabled?": "boolean",
	"movedFrom?": type("string").matching(new RegExp(RESOURCE_KEY_PATTERN_SOURCE)),
	"price?": ROBUX_PRICE_OR_NONE,
	[REDACTED_KEY]: gamePassRedacted,
});

const badgeEntry = type({
	"name": TEXT_NOT_NONE,
	"description": TEXT_NOT_NONE,
	"enabled?": "boolean",
	"icon?": iconMap,
	"iconBaseline?": environmentOnlyField("iconBaseline", "badges"),
	"importId?": environmentOnlyField("importId", "badges"),
	"movedFrom?": type("string").matching(new RegExp(RESOURCE_KEY_PATTERN_SOURCE)),
	[REDACTED_KEY]: badgeRedacted,
}).onUndeclaredKey("reject");

const badgesCollection = type({
	[`[/${RESOURCE_KEY_PATTERN_SOURCE}/]`]: withRetired(badgeEntry),
}).onUndeclaredKey("reject");

const passesCollection = type({
	[`[/${RESOURCE_KEY_PATTERN_SOURCE}/]`]: withRetired(gamePassEntry),
}).onUndeclaredKey("reject");

/**
 * Schema for a developer-product field Roblox retired on 2026-07-20. Any
 * authored value fails validation, and the issue names the replacement so
 * a config written for an earlier release says why it no longer loads.
 *
 * @param field - Name of the retired field.
 * @param replacement - The Roblox feature that replaces it.
 * @returns A schema that rejects every value.
 */
function retiredField(field: string, replacement: string): Type {
	return rejectedField(
		`${field} is no longer supported: Roblox retired it on 2026-07-20 (${replacement} replaces it). Remove this field.`,
	);
}

const retiredRegionalPricing = retiredField("isRegionalPricingEnabled", "managed pricing");
const retiredStorePage = retiredField("storePageEnabled", "Shop listing");

const developerProductEntry = type({
	"name": TEXT_NOT_NONE,
	"description": TEXT_NOT_NONE,
	"icon?": iconMap,
	"iconBaseline?": environmentOnlyField("iconBaseline", "products"),
	"importId?": environmentOnlyField("importId", "products"),
	"isManagedPricingEnabled?": "boolean",
	"isRegionalPricingEnabled?": retiredRegionalPricing,
	"movedFrom?": type("string").matching(new RegExp(RESOURCE_KEY_PATTERN_SOURCE)),
	"price?": ROBUX_PRICE_OR_NONE,
	[REDACTED_KEY]: productRedacted,
	"storePageEnabled?": retiredStorePage,
}).onUndeclaredKey("reject");

const productsCollection = type({
	[`[/${RESOURCE_KEY_PATTERN_SOURCE}/]`]: withRetired(developerProductEntry),
}).onUndeclaredKey("reject");

const ROBLOX_ID_DIGITS = "string.digits";
const ICON_BASELINE = "'accept-local-file'";

const placeEntry = type({
	"description?": TEXT_NOT_NONE,
	"displayName?": TEXT_NOT_NONE,
	"filePath?": "string",
	"icon?": iconMap.or(type.unit(none)),
	"movedFrom?": type("string").matching(new RegExp(RESOURCE_KEY_PATTERN_SOURCE)),
	[REDACTED_KEY]: placeRedacted,
	"serverSize?": POSITIVE_INTEGER,
	"templatePlaceId?": ROBLOX_ID_DIGITS,
}).onUndeclaredKey("reject");

const placesCollection = type({
	[`[/${RESOURCE_KEY_PATTERN_SOURCE}/]`]: withRetired(placeEntry),
}).onUndeclaredKey("reject");

const socialLink = type({
	title: "string",
	uri: "string",
}).onUndeclaredKey("reject");

const socialLinkOrNone = socialLink.or(type.unit(none));

const universeRetired = type("unknown").narrow((_value, ctx) => {
	return ctx.reject({ message: UNIVERSE_REMOVAL_UNAVAILABLE });
});

const universeEntry = type({
	"consoleEnabled?": "boolean",
	"desktopEnabled?": "boolean",
	"discordSocialLink?": socialLinkOrNone,
	"displayName?": TEXT_NOT_NONE,
	"facebookSocialLink?": socialLinkOrNone,
	"groupId?": ROBLOX_ID_DIGITS,
	"guildedSocialLink?": socialLinkOrNone,
	"icon?": iconMap.or(type.unit(none)),
	"mobileEnabled?": "boolean",
	"privateServerPriceRobux?": ROBUX_PRICE_OR_NONE,
	"retired?": universeRetired,
	"robloxGroupSocialLink?": socialLinkOrNone,
	"startPlace?": type("string").matching(new RegExp(RESOURCE_KEY_PATTERN_SOURCE)),
	"tabletEnabled?": "boolean",
	"twitchSocialLink?": socialLinkOrNone,
	"twitterSocialLink?": socialLinkOrNone,
	"universeId?": ROBLOX_ID_DIGITS,
	"visibility?": "'public' | 'private'",
	"voiceChatEnabled?": "boolean",
	"vrEnabled?": "boolean",
	"youtubeSocialLink?": socialLinkOrNone,
}).onUndeclaredKey("reject");

// The `state` keys core owns whatever the backend is, merged into every
// plugin fragment so a plugin never declares them.
const STATE_BACKEND_BASE = { "backend": "string", "locking?": "boolean" } as const;

// The shape every backend core knows about accepts, and the shape an
// unrecognized backend name falls back to so a config can name a backend
// this build has no declaration for.
const BUILTIN_STATE_SCHEMA = type({
	...STATE_BACKEND_BASE,
	"gistId?": "string > 0",
}).onUndeclaredKey("reject");

/**
 * One field-level problem to attribute, in the shape both the XOR collector
 * and an `ArkErrors` entry already have.
 */
interface AttributableIssue {
	/** Human-readable explanation of the problem. */
	readonly message: string;
	/** Path to the offending field, relative to the reporting narrow. */
	readonly path: ReadonlyArray<PropertyKey>;
}

/**
 * The slice of arktype's traversal context {@link attributeIssues} needs.
 * Structural so it does not reach into `@ark/schema`, which arktype does
 * not re-export.
 */
interface IssueSink {
	/** Path of the value currently being traversed. */
	readonly path: ReadonlyArray<PropertyKey>;
	/** Record one problem against the value being traversed. */
	readonly reject: (issue: { message: string; path: ReadonlyArray<PropertyKey> }) => false;
}

/**
 * Whether a value is a fragment {@link composeStateBackendSchema} can merge,
 * which an arktype schema over anything but an object is not.
 *
 * Answered by attempting the merge through arktype's untyped parser rather
 * than by inspecting the value, so the answer tracks what the composition
 * actually accepts. A plugin is ordinary JavaScript at runtime, so the
 * declared type is no guarantee, and an unmergeable fragment left to reach
 * the composition throws out of `loadConfig` instead of failing the load
 * with a typed error.
 *
 * Internal seam: not re-exported from `src/index.ts`.
 *
 * @param fragment - The raw `schema` value read off a plugin's declaration.
 * @returns `true` when the fragment merges.
 */
export function isStateBackendSchema(fragment: unknown): boolean {
	try {
		// arktype requires the spread key first.
		type.raw({ "...": fragment, ...STATE_BACKEND_BASE });
		return true;
	} catch {
		return false;
	}
}

/**
 * Check one `state` block against the **Backend** its `backend` key names.
 *
 * A block assembled from somewhere other than a config file, such as the
 * flags `bedrock state move` reads its destination off, otherwise reaches
 * a **Backend** builder unchecked: a missing coordinate would surface as
 * an opaque request failure against a store nothing addresses.
 *
 * Internal seam: not re-exported from `src/index.ts`.
 *
 * @param value - The assembled block, including its `backend` key.
 * @param registry - What the loaded plugins declared, which decides which
 * keys count as declared.
 * @returns The validated block, or every problem attributed to its key.
 */
export function parseStateConfig(
	value: unknown,
	registry: PluginRegistry,
): Result<StateConfig, ReadonlyArray<ConfigValidationIssue>> {
	const checked = buildStateSchema(registry)(value);
	if (checked instanceof ArkErrors) {
		const issues = Array.from(checked, (issue) => {
			return {
				message: issue.message,
				path: Array.from(issue.path, (segment) => String(segment)),
			};
		});

		return { err: issues, success: false };
	}

	return { data: checked, success: true };
}

/**
 * Merge one plugin's fragment with the key core owns, producing the schema
 * a `state` block naming that **Backend** validates against.
 *
 * @param fragment - The plugin's own declaration for its `state` keys.
 * @returns The composed block schema, rejecting every undeclared key.
 */
function composeStateBackendSchema(fragment: StateBackendSchema): Type<object> {
	return type(STATE_BACKEND_BASE).merge(fragment).onUndeclaredKey("reject");
}

/**
 * Attribute every issue to its own field. `ctx.path` re-roots each issue
 * under wherever the narrow sits, so a bad value lands on the field
 * carrying it rather than on the block as a whole.
 *
 * @param ctx - Traversal context of the narrow reporting the issues.
 * @param issues - Issues to attribute; empty when the value is valid.
 */
function attributeIssues(ctx: IssueSink, issues: ReadonlyArray<AttributableIssue>): void {
	for (const issue of issues) {
		ctx.reject({ message: issue.message, path: [...ctx.path, ...issue.path] });
	}
}

/**
 * Build the schema for one `state` block, dispatching on the authored
 * `backend` value so a plugin's fragment validates only the block that
 * named that plugin's backend.
 *
 * Dispatching rather than a union of arms is what keeps a failure
 * attributed to the offending field: a union reports one aggregate message
 * against the block itself.
 *
 * @param registry - What the loaded plugins declared.
 * @returns The `state` block schema for this set of plugins.
 */
function buildStateSchema(registry: PluginRegistry): Type<StateConfig> {
	const byBackend = new Map(
		Array.from(registry.stateBackends, ([name, registered]) => {
			return [name, composeStateBackendSchema(registered.declaration.schema)];
		}),
	);

	return type("object").narrow((value, ctx): value is StateConfig => {
		const backend = Reflect.get(value, "backend");
		const schema =
			(typeof backend === "string" ? byBackend.get(backend) : undefined) ??
			BUILTIN_STATE_SCHEMA;

		const checked = schema(value);
		if (checked instanceof ArkErrors) {
			attributeIssues(ctx, [...checked]);
		}

		// A rejected issue is what fails the value; this predicate's own
		// return says only what a value that was not rejected narrowed to.
		return true;
	});
}

const codegenConfig: Type<CodegenConfig> = type({
	"enabled?": OPTIONAL_BOOLEAN,
	"output?": OPTIONAL_STRING,
	"typeDeclarations?": OPTIONAL_BOOLEAN,
}).onUndeclaredKey("reject");

// Overlay schemas mirror the base entry schemas with every field optional.
// A places overlay without `placeId` provisions the place; the universe
// identity rule is checked separately.
const gamePassOverlay = type({
	"description?": TEXT_NOT_NONE,
	"icon?": iconMap,
	"iconBaseline?": ICON_BASELINE,
	"importId?": ROBLOX_ID_DIGITS,
	"isManagedPricingEnabled?": "boolean",
	"name?": TEXT_NOT_NONE,
	"price?": ROBUX_PRICE_OR_NONE,
	[REDACTED_KEY]: gamePassRedacted,
}).onUndeclaredKey("reject");

const badgeOverlay = type({
	"description?": TEXT_NOT_NONE,
	"enabled?": "boolean",
	"icon?": iconMap,
	"iconBaseline?": ICON_BASELINE,
	"importId?": ROBLOX_ID_DIGITS,
	"name?": TEXT_NOT_NONE,
	[REDACTED_KEY]: badgeRedacted,
}).onUndeclaredKey("reject");

const badgesOverlayCollection = type({
	[`[/${RESOURCE_KEY_PATTERN_SOURCE}/]`]: withRetired(badgeOverlay),
}).onUndeclaredKey("reject");

const passesOverlayCollection = type({
	[`[/${RESOURCE_KEY_PATTERN_SOURCE}/]`]: withRetired(gamePassOverlay),
}).onUndeclaredKey("reject");

const developerProductOverlay = type({
	"description?": TEXT_NOT_NONE,
	"icon?": iconMap,
	"iconBaseline?": ICON_BASELINE,
	"importId?": ROBLOX_ID_DIGITS,
	"isManagedPricingEnabled?": "boolean",
	"isRegionalPricingEnabled?": retiredRegionalPricing,
	"name?": TEXT_NOT_NONE,
	"price?": ROBUX_PRICE_OR_NONE,
	[REDACTED_KEY]: productRedacted,
	"storePageEnabled?": retiredStorePage,
}).onUndeclaredKey("reject");

const productsOverlayCollection = type({
	[`[/${RESOURCE_KEY_PATTERN_SOURCE}/]`]: withRetired(developerProductOverlay),
}).onUndeclaredKey("reject");

const placeOverlay = type({
	"description?": TEXT_NOT_NONE,
	"displayName?": TEXT_NOT_NONE,
	"filePath?": "string",
	"placeId?": ROBLOX_ID_DIGITS,
	[REDACTED_KEY]: placeRedacted,
	"serverSize?": POSITIVE_INTEGER,
	"templatePlaceId?": ROBLOX_ID_DIGITS,
}).onUndeclaredKey("reject");

const placesOverlayCollection = type({
	[`[/${RESOURCE_KEY_PATTERN_SOURCE}/]`]: withRetired(placeOverlay),
}).onUndeclaredKey("reject");

// `Partial<UniverseEntry>` is structurally equal to `UniverseEntry`
// itself because every field on `UniverseEntry` is optional. Reusing
// `universeEntry` here keeps the field set in lockstep and avoids a
// parallel declaration to drift. The XOR rule that ties root and
// per-environment `universeId` together lives on `rootSchema` below,
// where both sides of the relationship are in scope.
const universeOverlay = universeEntry;

/**
 * Build the schema for one entry under `environments`.
 *
 * @param stateSchema - Schema for this environment's `state` override.
 * @returns The environment-entry schema.
 */
function buildEnvironmentEntry(stateSchema: Type<StateConfig>): Type<EnvironmentEntry> {
	return type({
		"allowDeferredCreates?": OPTIONAL_BOOLEAN,
		"badges?": badgesOverlayCollection,
		"label?": OPTIONAL_STRING,
		"passes?": passesOverlayCollection,
		"paymentSource?": "'user' | undefined",
		"places?": placesOverlayCollection,
		"products?": productsOverlayCollection,
		[REDACTED_KEY]: environmentRedacted,
		"spendLimit?": OPTIONAL_ROBUX_PRICE,
		"state?": stateSchema,
		"universe?": universeOverlay,
	}).onUndeclaredKey("reject");
}

const displayNamePrefix: Type<DisplayNamePrefixConfig> = type({
	"enabled?": OPTIONAL_BOOLEAN,
	"format?": OPTIONAL_STRING,
}).onUndeclaredKey("reject");

/**
 * Validator for a parsed config value. Returns the validated `Config` on
 * success or a `validationFailed` `ConfigError` with one issue per
 * problem, each attributed to a field path. `sourceFile` appears in the
 * error so callers can point a human at the offending file.
 *
 * @since 0.2.0
 */
export type ConfigValidator = (input: unknown, sourceFile: string) => Result<Config, ConfigError>;

/**
 * Compile a config validator that knows what the loaded plugins declared,
 * so a `state` block carrying a plugin backend's own keys validates.
 *
 * The schema is compiled once per call, so build one validator per config
 * load rather than one per value checked.
 *
 * @since 0.2.0
 *
 * @param registry - What the loaded plugins declared, which decides which
 * `state` keys count as declared.
 * @returns A validator honouring those declarations.
 * @example
 *
 * ```ts
 * import { createConfigValidator } from "@bedrock-rbx/core";
 * import type { StateBackendDeclaration } from "@bedrock-rbx/core";
 *
 * import { type } from "arktype";
 *
 * const s3: StateBackendDeclaration = {
 *     name: "s3",
 *     schema: type({ bucket: "string > 0" }),
 *     createPort: () => ({ err: { reason: "example only" }, success: false }),
 * };
 *
 * const validate = createConfigValidator({
 *     stateBackends: new Map([["s3", { declaration: s3, specifier: "@example/state-s3" }]]),
 * });
 *
 * const result = validate(
 *     { environments: { production: {} }, state: { backend: "s3", bucket: "my-bucket" } },
 *     "bedrock.config.ts",
 * );
 *
 * expect(result.success).toBeTrue();
 * ```
 */
export function createConfigValidator(registry: PluginRegistry): ConfigValidator {
	const schema = buildRootSchema(registry);

	return function validateConfig(input, sourceFile) {
		const validated = schema(copyConfigInput(input));
		if (validated instanceof ArkErrors) {
			const issues = Array.from(validated, (issue) => {
				return {
					message: issue.message,
					path: Array.from(issue.path, (segment) => String(segment)),
				};
			});

			return {
				err: { issues, kind: "validationFailed", sourceFile },
				success: false,
			};
		}

		// The runtime narrow rejects every value violating the universeId XOR
		// rule, so a successful validation always lands in one arm of the
		// discriminated `Config` union. It cannot be constructed rather than
		// asserted: `ConfigEnvironmentUniverseId` types the root `universeId`
		// as a phantom error-brand (`… & { errorBrand: never }`) so authoring
		// a config in TypeScript reports the XOR violation as a readable
		// message. No runtime value can inhabit that brand, so no sound
		// construction of that arm exists; the assertion is what bridges
		// validated data to the authoring-time type.
		// eslint-disable-next-line ts/no-unsafe-type-assertion -- target arm carries a compile-time-only error brand
		return { data: validated as unknown as Config, success: true };
	};
}

/**
 * Validate a parsed config value against the runtime schema, knowing only
 * the backends core ships. Use {@link createConfigValidator} when plugins
 * may have declared backends of their own.
 *
 * @since 0.1.0
 *
 * @param input - Parsed value from a config source (object tree from a
 * config loader, or a hand-built literal). Shape is checked, not assumed.
 * @param sourceFile - Path or identifier of the source file, used in the
 * `validationFailed` error.
 * @returns `Ok` with the validated `Config`, or `Err` with a
 * `validationFailed` error carrying each issue's field path.
 * @example
 *
 * ```ts
 * import { validateConfig } from "@bedrock-rbx/core";
 *
 * const ok = validateConfig(
 *     {
 *         environments: { production: {} },
 *         passes: {
 *             "vip-pass": {
 *                 description: "VIP perks.",
 *                 icon: { "en-us": "assets/vip.png" },
 *                 name: "VIP Pass",
 *                 price: 500,
 *             },
 *         },
 *     },
 *     "bedrock.config.ts",
 * );
 * expect(ok.success).toBeTrue();
 *
 * const err = validateConfig(
 *     { environments: { production: {} }, passes: { "vip-pass": { name: "VIP" } } },
 *     "bedrock.config.ts",
 * );
 * expect(err.success).toBeFalse();
 * if (!err.success) {
 *     expect(err.err.kind).toBe("validationFailed");
 * }
 * ```
 */
// eslint-disable-next-line flawless/no-redundant-type-annotation -- isolatedDeclarations requires the annotation on an exported call result
export const validateConfig: ConfigValidator = createConfigValidator(EMPTY_PLUGIN_REGISTRY);

/**
 * Build the schema for the `environments` collection.
 *
 * @param stateSchema - Schema for each environment's `state` override.
 * @returns The environments-collection schema.
 */
function buildEnvironmentsCollection(
	stateSchema: Type<StateConfig>,
): Type<Record<string, EnvironmentEntry>> {
	return type({
		[`[/${ENV_NAME_PATTERN_SOURCE}/]`]: buildEnvironmentEntry(stateSchema),
	})
		.onUndeclaredKey("reject")
		.narrow((value, ctx) => {
			if (Object.keys(value).length === 0) {
				return ctx.mustBe("an environments record with at least one declared environment");
			}

			return true;
		});
}

/**
 * Build the root config schema.
 *
 * The result is intentionally not annotated `Type<Config>` because
 * `Config` is a discriminated union enforcing the universeId XOR rule at
 * the type level. The arktype schema describes the loose authored-shape
 * that's structurally a supertype of every union arm; the runtime narrow
 * rejects any value that doesn't satisfy one arm so `validateConfig` can
 * cast the result to `Config` safely. Splitting the schema into two
 * `.or()` variants would mirror the type union but duplicate every field
 * declaration without buying additional runtime coverage on top of the
 * narrow.
 *
 * @param registry - What the loaded plugins declared, which decides which
 * `state` keys count as declared.
 * @returns The root schema to validate a parsed config against.
 */
function buildRootSchema(registry: PluginRegistry): Type<object> {
	const stateSchema = buildStateSchema(registry);

	return type({
		"badges?": badgesCollection,
		"codegen?": codegenConfig,
		"displayNamePrefix?": displayNamePrefix,
		"environments": buildEnvironmentsCollection(stateSchema),
		"extends?": "unknown",
		"orphans?": "'error' | 'retire'",
		"passes?": passesCollection,
		"places?": placesCollection,
		"plugins?": "string[] | undefined",
		"products?": productsCollection,
		"state?": stateSchema,
		"universe?": universeEntry,
	})
		.onUndeclaredKey("reject")
		.narrow((value, ctx) => {
			attributeIssues(ctx, collectUniverseIdIssues(value));
			attributeIssues(ctx, collectManagedPricingIssues(value));
			attributeIssues(ctx, collectRetiredOverlayIssues(value));
			attributeIssues(ctx, collectStartPlaceIssues(value));

			// As in the `state` block above: rejecting is what fails the
			// value, so this narrow reports no verdict of its own.
			return true;
		});
}
