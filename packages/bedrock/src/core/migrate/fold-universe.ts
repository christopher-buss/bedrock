import { asRobloxAssetId } from "../../types/ids.ts";
import type { UniverseOutputs } from "../resources.ts";
import type { UniverseEntry } from "../schema.ts";
import { foldBlockedExperienceFields } from "./fold-blocked-experience-fields.ts";
import { foldDisplayName } from "./fold-display-name.ts";
import {
	type ExperienceIconFold,
	foldExperienceIcon,
	type MantleExperienceIcon,
} from "./fold-experience-icon.ts";
import { foldSocialLinks } from "./fold-social-links.ts";
import {
	blockedWarning,
	EMPTY_FRAGMENT,
	type FoldFragment,
	interpretiveWarning,
	isObjectPayload,
	mergeFragment,
} from "./fold-universe-shared.ts";
import type { MigrationWarning } from "./migration-report.ts";
import type { MantleResource } from "./types.ts";

const EXPERIENCE_KIND = "experience";
const EXPERIENCE_ACTIVATION_KIND = "experienceActivation";
const EXPERIENCE_CONFIGURATION_KIND = "experienceConfiguration";
const SPATIAL_VOICE_KIND = "spatialVoice";

const PLAYABLE_DEVICE_TO_FLAG: Readonly<
	Record<string, "consoleEnabled" | "desktopEnabled" | "mobileEnabled" | "tabletEnabled">
> = {
	Computer: "desktopEnabled",
	Console: "consoleEnabled",
	Phone: "mobileEnabled",
	Tablet: "tabletEnabled",
};

/**
 * Output of folding the experience-related Mantle resources of one
 * environment into Bedrock's `universe` shape.
 *
 * `entry` populates the bedrock `Config.universe` block. `outputs`
 * populates the matching `BedrockState` resource's `outputs` field.
 * `warnings` carries per-rule diagnostics that the migration report
 * presents to the user.
 */
export interface UniverseFold {
	/**
	 * Bedrock universe entry populated from the experience resource. Carries
	 * `universeId` because the Mantle state always knows which universe the
	 * environment targets; downstream consumers rely on the post-merge
	 * invariant that `universeId` is present.
	 */
	readonly entry: UniverseEntry & { universeId: string };
	/** Folded experience icon; absent when no experience icon folded. */
	readonly mantleIcon?: MantleExperienceIcon | undefined;
	/**
	 * Roblox-assigned identifiers carried into
	 * `BedrockState.resources[*].outputs`.
	 */
	readonly outputs: UniverseOutputs;
}

interface UniverseFoldResult extends UniverseFold {
	/**
	 * Per-rule diagnostics emitted while folding this environment's resources.
	 */
	readonly warnings: ReadonlyArray<MigrationWarning>;
}

interface ExperienceOutputs {
	readonly assetId: string;
	readonly startPlaceId: string;
}

/**
 * Fold the universe-contributing Mantle resources of one environment
 * into a `UniverseEntry` plus matching `UniverseOutputs`.
 *
 * Returns `undefined` when no `experience_singleton` resource is present;
 * the caller treats that as "this environment has no universe to migrate"
 * and omits the `universe` field from the resulting `Config`.
 *
 * @param resources - Resource list for one Mantle environment.
 * @returns The folded universe data plus warnings, or `undefined` when
 *   no `experience_singleton` is present.
 */
export function foldUniverse(
	resources: ReadonlyArray<MantleResource>,
): undefined | UniverseFoldResult {
	const experience = resources.find((resource) => resource.kind === EXPERIENCE_KIND);
	if (experience === undefined) {
		return undefined;
	}

	const outputs = readExperienceOutputs(experience);
	if (outputs === undefined) {
		return undefined;
	}

	const icon = foldExperienceIcon(resources, outputs.startPlaceId);
	const fragments = collectUniverseFragments(resources, icon);

	const entry: UniverseEntry & { universeId: string } = { universeId: outputs.assetId };
	const universeOutputs: UniverseOutputs = {
		rootPlaceId: asRobloxAssetId(outputs.startPlaceId),
	};
	for (const fragment of fragments) {
		Object.assign(entry, fragment.entryFragment);
		Object.assign(universeOutputs, fragment.outputsFragment);
	}

	const warnings = fragments.flatMap((fragment) => fragment.warnings);

	return {
		entry,
		mantleIcon: icon.mantleIcon,
		outputs: universeOutputs,
		warnings,
	};
}

function collectUniverseFragments(
	resources: ReadonlyArray<MantleResource>,
	icon: ExperienceIconFold,
): ReadonlyArray<FoldFragment> {
	return [
		foldPlayableDevices(resources),
		foldPrivateServers(resources),
		foldVoiceChat(resources),
		foldExperienceActivation(resources),
		foldSocialLinks(resources),
		foldDisplayName(resources),
		foldGroupId(resources),
		icon,
		foldBlockedExperienceFields(resources),
	];
}

function coerceRobloxId(value: unknown): string | undefined {
	if (typeof value === "string") {
		return value;
	}

	if (Number.isInteger(value)) {
		return String(value);
	}

	return undefined;
}

function readExperienceOutputs(resource: MantleResource): ExperienceOutputs | undefined {
	const raw = resource.outputs;
	if (!isObjectPayload(raw)) {
		return undefined;
	}

	const assetId = coerceRobloxId(raw["assetId"]);
	const startPlaceId = coerceRobloxId(raw["startPlaceId"]);
	if (assetId === undefined || startPlaceId === undefined) {
		return undefined;
	}

	return { assetId, startPlaceId };
}

const PLAYABLE_DEVICES_PATH = "experienceConfiguration_singleton.playableDevices";

function mapPlayableDevice(raw: unknown): FoldFragment {
	const flag = typeof raw === "string" ? PLAYABLE_DEVICE_TO_FLAG[raw] : undefined;
	if (flag === undefined) {
		return {
			entryFragment: {},
			warnings: [
				blockedWarning(
					PLAYABLE_DEVICES_PATH,
					`Unknown playableDevices value: ${String(raw)}`,
				),
			],
		};
	}

	return {
		entryFragment: { [flag]: true },
		warnings: [
			interpretiveWarning({
				bedrockPath: `universe.${flag}`,
				mantlePath: PLAYABLE_DEVICES_PATH,
				rule: "list-to-flag",
			}),
		],
	};
}

function foldPlayableDevices(resources: ReadonlyArray<MantleResource>): FoldFragment {
	const config = resources.find((resource) => resource.kind === EXPERIENCE_CONFIGURATION_KIND);
	if (config === undefined || !isObjectPayload(config.inputs)) {
		return EMPTY_FRAGMENT;
	}

	const { playableDevices } = config.inputs;
	if (!Array.isArray(playableDevices)) {
		return EMPTY_FRAGMENT;
	}

	return playableDevices.reduce<FoldFragment>(
		(accumulator, raw) => mergeFragment(accumulator, mapPlayableDevice(raw)),
		EMPTY_FRAGMENT,
	);
}

const PRIVATE_SERVERS_DISABLED: FoldFragment = {
	entryFragment: {},
	warnings: [
		interpretiveWarning({
			bedrockPath: "universe.privateServerPriceRobux",
			mantlePath: "experienceConfiguration_singleton.allowPrivateServers",
			rule: "private-servers-disabled-omitted",
		}),
	],
};

function pricedPrivateServersFragment(price: number): FoldFragment {
	return {
		entryFragment: { privateServerPriceRobux: price },
		warnings: [
			interpretiveWarning({
				bedrockPath: "universe.privateServerPriceRobux",
				mantlePath: "experienceConfiguration_singleton.privateServerPrice",
				rule: "private-servers-priced",
			}),
		],
	};
}

function readIsActive(resources: ReadonlyArray<MantleResource>): boolean | undefined {
	const activation = resources.find((resource) => resource.kind === EXPERIENCE_ACTIVATION_KIND);
	if (activation === undefined || !isObjectPayload(activation.inputs)) {
		return undefined;
	}

	const { isActive } = activation.inputs;
	return typeof isActive === "boolean" ? isActive : undefined;
}

function foldExperienceActivation(resources: ReadonlyArray<MantleResource>): FoldFragment {
	const active = readIsActive(resources);
	if (active === undefined) {
		return EMPTY_FRAGMENT;
	}

	return { entryFragment: { visibility: active ? "public" : "private" }, warnings: [] };
}

function foldVoiceChat(resources: ReadonlyArray<MantleResource>): FoldFragment {
	const voice = resources.find((resource) => resource.kind === SPATIAL_VOICE_KIND);
	if (voice === undefined || !isObjectPayload(voice.inputs)) {
		return EMPTY_FRAGMENT;
	}

	const { enabled } = voice.inputs;
	if (typeof enabled !== "boolean") {
		return EMPTY_FRAGMENT;
	}

	return {
		entryFragment: { voiceChatEnabled: enabled },
		warnings: [
			interpretiveWarning({
				bedrockPath: "universe.voiceChatEnabled",
				mantlePath: "spatialVoice_singleton.enabled",
				rule: "voice-chat-enabled",
			}),
		],
	};
}

function foldPrivateServers(resources: ReadonlyArray<MantleResource>): FoldFragment {
	const config = resources.find((resource) => resource.kind === EXPERIENCE_CONFIGURATION_KIND);
	if (config === undefined || !isObjectPayload(config.inputs)) {
		return EMPTY_FRAGMENT;
	}

	const { allowPrivateServers, privateServerPrice } = config.inputs;
	if (allowPrivateServers === false) {
		return PRIVATE_SERVERS_DISABLED;
	}

	if (allowPrivateServers !== true || typeof privateServerPrice !== "number") {
		return EMPTY_FRAGMENT;
	}

	return pricedPrivateServersFragment(privateServerPrice);
}

/**
 * Carry Mantle's `experience_singleton.groupId` onto the universe entry.
 * Migrated universes are adopted, so the field acts as the ownership
 * check on the next deploy. The Mantle null sentinel (`~`) is normalized
 * to `undefined` by `parseState`, so absent and null both leave the
 * entry without a `groupId`.
 *
 * @param resources - Mantle resource list for one environment.
 * @returns A fragment carrying `groupId`, or an empty fragment.
 */
function foldGroupId(resources: ReadonlyArray<MantleResource>): FoldFragment {
	const experience = resources.find((resource) => resource.kind === EXPERIENCE_KIND);
	if (experience === undefined || !isObjectPayload(experience.inputs)) {
		return EMPTY_FRAGMENT;
	}

	const groupId = coerceRobloxId(experience.inputs["groupId"]);
	return groupId === undefined ? EMPTY_FRAGMENT : { entryFragment: { groupId }, warnings: [] };
}
