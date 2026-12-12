import type { Result } from "@bedrock-rbx/ocale";
import type { SocialLink } from "@bedrock-rbx/ocale/universes";

import { type } from "arktype";

import { asRobloxAssetId } from "../../types/ids.ts";
import type { UniverseDesiredInput } from "../flatten.ts";
import { copyDeclaredIcon, hashIconLocalesAsync, iconHashesEqual, iconMap } from "../icons.ts";
import { resolveUniverseId } from "../resolve-roblox-id.ts";
import {
	copyDeclaredSocialLinks,
	type ResourceCurrentState,
	SOCIAL_LINK_FIELDS,
	UNIVERSE_MANAGED_FLAGS,
	UNIVERSE_SINGLETON_KEY,
	type UniverseDesiredState,
} from "../resources.ts";
import { UNIVERSE_REMOVAL_UNAVAILABLE } from "../retirement-refusals.ts";
import type { ResolvedConfig } from "../schema.ts";
import type { BuildDesiredError, KindIo, ResourceKindModule } from "./module.ts";

const OPTIONAL_BOOLEAN = "boolean | undefined";

const socialLink = type({
	title: "string",
	uri: "string",
}).onUndeclaredKey("reject");

const socialLinkOrUndefined = socialLink.or("undefined");

const entrySchema = type({
	"consoleEnabled?": OPTIONAL_BOOLEAN,
	"desktopEnabled?": OPTIONAL_BOOLEAN,
	"discordSocialLink?": socialLinkOrUndefined,
	"displayName?": "string | undefined",
	"facebookSocialLink?": socialLinkOrUndefined,
	"groupId?": "string.digits | undefined",
	"guildedSocialLink?": socialLinkOrUndefined,
	"icon?": iconMap.or("undefined"),
	"mobileEnabled?": OPTIONAL_BOOLEAN,
	"privateServerPriceRobux?": "number.integer >= 0 | undefined",
	"robloxGroupSocialLink?": socialLinkOrUndefined,
	"startPlace?": "string | undefined",
	"tabletEnabled?": OPTIONAL_BOOLEAN,
	"twitchSocialLink?": socialLinkOrUndefined,
	"twitterSocialLink?": socialLinkOrUndefined,
	"universeId?": "string.digits | undefined",
	"visibility?": "'public' | 'private'",
	"voiceChatEnabled?": OPTIONAL_BOOLEAN,
	"vrEnabled?": OPTIONAL_BOOLEAN,
	"youtubeSocialLink?": socialLinkOrUndefined,
}).onUndeclaredKey("reject");

/**
 * Resolve the managed field names the universe driver must apply to converge
 * `current` onto `desired`. On update (a known `current`) this is exactly
 * {@link changedFieldsBetween}, so the constructed `updateMask` and the
 * root-place `displayName` patch touch only drifted fields. On create
 * (`current` omitted) every declared field is returned so a freshly adopted
 * universe is fully reconciled. Sharing this predicate with drift detection
 * keeps the patch set and the diff from diverging.
 *
 * @param desired - Desired universe state from the resolved config.
 * @param current - Last-known state, or `undefined` on create.
 * @returns Set of managed field names the driver should apply. On the update
 *   path it mirrors {@link changedFieldsBetween} and so can include
 *   `universeId` when the adopted identifier itself differs; the driver uses
 *   `universeId` only as the request identifier, never as a patch field.
 */
export function changedUniverseFields(
	desired: UniverseDesiredState,
	current?: ResourceCurrentState<"universe">,
): ReadonlySet<string> {
	return new Set(
		current === undefined
			? declaredUniverseFields(desired)
			: changedFieldsBetween(desired, current),
	);
}

function socialLinkEqual(a: SocialLink | undefined, b: SocialLink | undefined): boolean {
	if (a === undefined) {
		return b === undefined;
	}

	if (b === undefined) {
		return false;
	}

	return a.title === b.title && a.uri === b.uri;
}

function changedIconFields(
	desired: UniverseDesiredState,
	current: ResourceCurrentState<"universe">,
): ReadonlyArray<string> {
	if (!("icon" in desired)) {
		return [];
	}

	const { iconStartPlaceId, rootPlaceId } = current.outputs;
	return [
		...(iconHashesEqual(current.iconFileHashes, desired.iconFileHashes) ? [] : ["icon"]),
		...(iconStartPlaceId === rootPlaceId || desired.icon === undefined
			? []
			: ["iconStartPlaceId"]),
	];
}

function changedFieldsBetween(
	desired: UniverseDesiredState,
	current: ResourceCurrentState<"universe">,
): ReadonlyArray<string> {
	return [
		...(desired.visibility === undefined ||
		(resolveUniverseId(desired, current) === resolveUniverseId(current, current) &&
			desired.visibility === current.visibility)
			? []
			: ["visibility"]),
		...(resolveUniverseId(desired, current) === resolveUniverseId(current, current)
			? []
			: ["universeId"]),
		...UNIVERSE_MANAGED_FLAGS.filter((flag) => {
			const isDesiredEnabled = desired[flag];
			return isDesiredEnabled !== undefined && isDesiredEnabled !== current[flag];
		}),
		...(desired.displayName === undefined || desired.displayName === current.displayName
			? []
			: ["displayName"]),
		...("privateServerPriceRobux" in desired &&
		desired.privateServerPriceRobux !== current.privateServerPriceRobux
			? ["privateServerPriceRobux"]
			: []),
		...SOCIAL_LINK_FIELDS.filter(
			(field) => field in desired && !socialLinkEqual(desired[field], current[field]),
		),
		...changedIconFields(desired, current),
	];
}

function declaredUniverseFields(desired: UniverseDesiredState): ReadonlyArray<string> {
	return [
		...(desired.visibility === undefined ? [] : ["visibility"]),
		...UNIVERSE_MANAGED_FLAGS.filter((flag) => desired[flag] !== undefined),
		...(desired.displayName === undefined ? [] : ["displayName"]),
		...("privateServerPriceRobux" in desired ? ["privateServerPriceRobux"] : []),
		...SOCIAL_LINK_FIELDS.filter((field) => field in desired),
		...("icon" in desired ? ["icon"] : []),
	];
}

function flatten(config: ResolvedConfig): ReadonlyArray<UniverseDesiredInput> {
	const entry = config.universe;
	if (entry === undefined) {
		return [];
	}

	const base: UniverseDesiredInput = {
		...(entry.visibility === undefined ? {} : { visibility: entry.visibility }),
		key: UNIVERSE_SINGLETON_KEY,
		consoleEnabled: entry.consoleEnabled,
		desktopEnabled: entry.desktopEnabled,
		displayName: entry.displayName,
		kind: "universe",
		mobileEnabled: entry.mobileEnabled,
		tabletEnabled: entry.tabletEnabled,
		...(entry.universeId === undefined
			? {}
			: { universeId: asRobloxAssetId(entry.universeId) }),
		voiceChatEnabled: entry.voiceChatEnabled,
		vrEnabled: entry.vrEnabled,
		...copyDeclaredSocialLinks(entry),
		...copyDeclaredIcon(entry),
	};

	return [
		"privateServerPriceRobux" in entry
			? { ...base, privateServerPriceRobux: entry.privateServerPriceRobux }
			: base,
	];
}

function buildBaseDesired(input: UniverseDesiredInput): UniverseDesiredState {
	const base: UniverseDesiredState = {
		...(input.visibility === undefined ? {} : { visibility: input.visibility }),
		key: input.key,
		consoleEnabled: input.consoleEnabled,
		desktopEnabled: input.desktopEnabled,
		displayName: input.displayName,
		kind: "universe",
		mobileEnabled: input.mobileEnabled,
		tabletEnabled: input.tabletEnabled,
		...(input.universeId === undefined ? {} : { universeId: input.universeId }),
		voiceChatEnabled: input.voiceChatEnabled,
		vrEnabled: input.vrEnabled,
		...copyDeclaredSocialLinks(input),
		...copyDeclaredIcon(input),
	};

	return "privateServerPriceRobux" in input
		? { ...base, privateServerPriceRobux: input.privateServerPriceRobux }
		: base;
}

async function normalizeAsync(
	input: UniverseDesiredInput,
	io: KindIo,
): Promise<Result<UniverseDesiredState, BuildDesiredError>> {
	const base = buildBaseDesired(input);
	if (input.icon === undefined) {
		return { data: base, success: true };
	}

	const hashes = await hashIconLocalesAsync({ key: input.key, icon: input.icon }, io);
	return hashes.success
		? { data: { ...base, iconFileHashes: hashes.data }, success: true }
		: hashes;
}

function fieldsEqual(
	desired: UniverseDesiredState,
	current: ResourceCurrentState<"universe">,
): boolean {
	return changedFieldsBetween(desired, current).length === 0;
}

/**
 * Resource-kind module for the singleton Roblox universe. Owns the entry
 * schema, flattening, pass-through normalize (no file I/O), and
 * drift-equality for the `universe` kind.
 */
export const universeKind = {
	assertRetirable(key) {
		return {
			err: {
				key,
				kind: "retirementRejected",
				message: UNIVERSE_REMOVAL_UNAVAILABLE,
			},
			success: false,
		};
	},
	changedFieldsBetween,
	entrySchema,
	fieldsEqual,
	flatten,
	kind: "universe",
	normalize: normalizeAsync,
} satisfies ResourceKindModule<"universe">;
