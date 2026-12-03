import type { RobloxAssetId } from "../types/ids.ts";
import type { AddFieldsEdit, ConfigEdit, EditValue } from "./config-editor/edit-config.ts";
import { environmentPrefix, withoutPrefix } from "./environment-prefix.ts";
import { notLive, untrackedRefusal, withIconOutcome } from "./import-adopt-selection.ts";
import { importIconPath } from "./import-key.ts";
import { declaredPlaceIds, isRootEntry, rootPlaceIds } from "./import-places.ts";
import type {
	AdoptField,
	AdoptIcon,
	AdoptItem,
	ImportPlanInput,
	ImportRefusal,
} from "./import-plan-types.ts";
import { redactionMark } from "./import-redaction.ts";
import type { ResourceLiveState } from "./live-state.ts";
import { placeOverride } from "./redact-resources.ts";
import { SOCIAL_LINK_FIELDS } from "./resources.ts";

/** Fields an entry already declares, root first, then the overlay. */
interface Declared {
	readonly overlay: Readonly<Record<string, unknown>>;
	readonly root: Readonly<Record<string, unknown>>;
}

/** What one listed resource is made from. */
interface AdoptSource {
	readonly declared: Declared;
	readonly environment: string;
	readonly iconId: RobloxAssetId | undefined;
	readonly paths: { readonly overlay: string; readonly root: string };
	readonly placeholders: {
		readonly description?: string | undefined;
		readonly displayName?: string | undefined;
	};
	readonly prefix: string;
	/** Whether the Environment redacts; its live icon is then never adopted. */
	readonly redacted: boolean;
}

const UNIVERSE_FLAGS = [
	"consoleEnabled",
	"desktopEnabled",
	"mobileEnabled",
	"tabletEnabled",
	"vrEnabled",
	"voiceChatEnabled",
	"privateServerPriceRobux",
] as const;

/**
 * The tracked universe and the places the config declares for the source
 * Environment, each with what an adopt of its unmanaged fields writes.
 *
 * @param input - Config, source Environment and live lists.
 * @returns The universe first, then each declared live place.
 */
export function adoptableItems(input: ImportPlanInput): ReadonlyArray<AdoptItem> {
	return [...universeItems(input), ...placeItems(input)];
}

/**
 * Plan the adopt selections: the planned items, their config edits and the
 * refused selections.
 *
 * @param input - The plan input with its adopt selections.
 * @param adoptable - Every adoptable item.
 * @returns The adopted items, edits and refusals, in selection order.
 */
export function planAdopt(
	input: ImportPlanInput,
	adoptable: ReadonlyArray<AdoptItem>,
): {
	readonly adopted: ReadonlyArray<AdoptItem>;
	readonly edits: ReadonlyArray<ConfigEdit>;
	readonly refused: ReadonlyArray<ImportRefusal>;
} {
	const adopted: Array<AdoptItem> = [];
	const edits: Array<ConfigEdit> = [];
	const refused: Array<ImportRefusal> = [];
	const selections = input.adopt ?? [];
	for (const selection of selections) {
		const found = adoptable.find(({ kind, robloxId }) => {
			return kind === selection.kind && robloxId === selection.robloxId;
		});
		if (found === undefined) {
			refused.push(notLive(input.environment, selection));
			continue;
		}

		const untracked = untrackedRefusal(input, selection);
		if (untracked !== undefined) {
			refused.push(untracked);
			continue;
		}

		const item = withIconOutcome(found, selection.icon);
		adopted.push(item);
		edits.push(...adoptEdits(item));
	}

	return { adopted, edits, refused };
}

function iconPlan({ declared, iconId, paths, redacted }: AdoptSource): AdoptIcon | undefined {
	if (iconId === undefined || redacted || declared.overlay["icon"] !== undefined) {
		return undefined;
	}

	const rootIcon = declared.root["icon"];
	if (rootIcon === undefined) {
		return { assetId: iconId, path: paths.root };
	}

	return typeof rootIcon === "object" && rootIcon !== null && "en-us" in rootIcon
		? { assetId: iconId, compareWith: String(rootIcon["en-us"]), path: paths.overlay }
		: undefined;
}

function sourceOf(
	{ config, environment }: ImportPlanInput,
	parts: Pick<AdoptSource, "declared" | "iconId" | "paths" | "placeholders" | "redacted">,
): AdoptSource {
	return { ...parts, environment, prefix: environmentPrefix(config, environment) };
}

function fieldsOf(entry: object | undefined): Readonly<Record<string, unknown>> {
	return Object.fromEntries(Object.entries(entry ?? {}));
}

function universeSource(input: ImportPlanInput, live: ResourceLiveState<"universe">): AdoptSource {
	const { config, environment } = input;
	const redacted = config.environments[environment]?.redacted;
	return sourceOf(input, {
		declared: {
			overlay: fieldsOf(config.environments[environment]?.universe),
			root: fieldsOf(config.universe),
		},
		iconId: live.outputs.iconAssetIds?.["en-us"],
		paths: {
			overlay: `.bedrock/assets/${environment}/universe.png`,
			root: ".bedrock/assets/universe.png",
		},
		placeholders:
			typeof redacted === "object"
				? { description: redacted.description, displayName: redacted.displayName }
				: {},
		redacted: redactionMark(config, environment).redacted === true,
	});
}

function isDeclared({ overlay, root }: Declared, field: string): boolean {
	return root[field] !== undefined || overlay[field] !== undefined;
}

function valueField(
	source: AdoptSource,
	{ field, value }: { readonly field: string; readonly value: EditValue | undefined },
): AdoptField {
	if (isDeclared(source.declared, field)) {
		return { field, status: "declared" };
	}

	return value === undefined || value === ""
		? { field, status: "noLiveValue" }
		: { field, status: "adopt", value };
}

function textField(
	source: AdoptSource,
	{
		field,
		live,
	}: { readonly field: "description" | "displayName"; readonly live: string | undefined },
): AdoptField {
	const value = field === "displayName" ? withoutPrefix(live ?? "", source.prefix) : live;
	const placeholder = source.placeholders[field];
	if (placeholder !== undefined && value === placeholder && !isDeclared(source.declared, field)) {
		return { field, status: "placeholder" };
	}

	return valueField(source, { field, value });
}

function iconField(source: AdoptSource, icon: AdoptIcon | undefined): AdoptField {
	if (icon === undefined) {
		if (isDeclared(source.declared, "icon")) {
			return { field: "icon", status: "declared" };
		}

		return source.redacted && source.iconId !== undefined
			? { field: "icon", status: "placeholder" }
			: { field: "icon", status: "noLiveValue" };
	}

	return {
		...(icon.compareWith === undefined ? {} : { environment: source.environment }),
		field: "icon",
		status: "adopt",
		value: { "en-us": icon.path },
	};
}

function universeFields(
	source: AdoptSource,
	{
		icon,
		live,
	}: { readonly icon: AdoptIcon | undefined; readonly live: ResourceLiveState<"universe"> },
): ReadonlyArray<AdoptField> {
	const visibility: AdoptField =
		live.visibility === undefined && !isDeclared(source.declared, "visibility")
			? { field: "visibility", status: "unspecified" }
			: valueField(source, { field: "visibility", value: live.visibility });
	return [
		textField(source, { field: "displayName", live: live.displayName }),
		visibility,
		...UNIVERSE_FLAGS.map((field) => valueField(source, { field, value: live[field] })),
		...SOCIAL_LINK_FIELDS.map((field) => {
			const link = live[field];
			return valueField(source, {
				field,
				value: link === undefined ? undefined : { title: link.title, uri: link.uri },
			});
		}),
		iconField(source, icon),
	];
}

function universeItems(input: ImportPlanInput): ReadonlyArray<AdoptItem> {
	const [entry] = input.live.universe ?? [];
	if (entry === undefined) {
		return [];
	}

	const [robloxId, live] = entry;
	const { config, environment } = input;
	const source = universeSource(input, live);
	const icon = iconPlan(source);
	return [
		{
			key: "universe",
			name: live.displayName ?? "",
			fields: universeFields(source, { icon, live }),
			icon,
			kind: "universe",
			...redactionMark(config, environment),
			robloxId,
		},
	];
}

function placeSource(
	input: ImportPlanInput,
	{ key, live }: { readonly key: string; readonly live: ResourceLiveState<"place"> },
): AdoptSource {
	const { config, environment } = input;
	const overlay = config.environments[environment]?.places?.[key];
	const root = config.places?.[key];
	const override = placeOverride(config.environments[environment]?.redacted, {
		overlay: overlay?.redacted,
		root: root?.redacted,
	});
	const overlayPath = `.bedrock/assets/${environment}/places/${key}.png`;
	return sourceOf(input, {
		declared: { overlay: fieldsOf(overlay), root: fieldsOf(root) },
		iconId: live.outputs.iconAssetIds?.["en-us"],
		paths: {
			overlay: overlayPath,
			root: isRootEntry(root) ? importIconPath("place", key) : overlayPath,
		},
		placeholders: {
			description: override?.description,
			displayName: override?.displayName,
		},
		redacted: override !== undefined,
	});
}

/**
 * Write each adopted field of an overlay-only place to its Environment's
 * overlay.
 *
 * @param fields - The planned fields.
 * @param environment - The source Environment.
 * @returns The fields, each adopted one aimed at the overlay.
 */
function onOverlay(
	fields: ReadonlyArray<AdoptField>,
	environment: string,
): ReadonlyArray<AdoptField> {
	return fields.map((field) => (field.status === "adopt" ? { ...field, environment } : field));
}

function placeItem(
	input: ImportPlanInput,
	{
		key,
		live,
		robloxId,
	}: {
		readonly key: string;
		readonly live: ResourceLiveState<"place">;
		readonly robloxId: RobloxAssetId;
	},
): AdoptItem {
	const source = placeSource(input, { key, live });
	const isStart = rootPlaceIds(input.live).has(robloxId);
	const icon = isStart ? undefined : iconPlan(source);
	const startIcon =
		isStart && source.iconId !== undefined && !isDeclared(source.declared, "icon");
	const fields: ReadonlyArray<AdoptField> = [
		textField(source, { field: "displayName", live: live.displayName }),
		textField(source, { field: "description", live: live.description }),
		valueField(source, { field: "serverSize", value: live.serverSize }),
		startIcon ? { field: "icon", status: "startPlaceIcon" } : iconField(source, icon),
	];
	return {
		key,
		name: live.displayName ?? "",
		fields: isRootEntry(input.config.places?.[key])
			? fields
			: onOverlay(fields, input.environment),
		icon,
		kind: "place",
		...(source.redacted ? { redacted: true } : {}),
		robloxId,
	};
}

function placeItems(input: ImportPlanInput): ReadonlyArray<AdoptItem> {
	return declaredPlaceIds(input.config, input.environment).flatMap(([robloxId, key]) => {
		const live = input.live.place?.get(robloxId);
		return live === undefined ? [] : [placeItem(input, { key, live, robloxId })];
	});
}

function adoptEdits(item: AdoptItem): ReadonlyArray<AddFieldsEdit> {
	const groups = new Map<string | undefined, Record<string, EditValue>>();
	for (const field of item.fields) {
		if (field.status !== "adopt") {
			continue;
		}

		const fields = groups.get(field.environment) ?? {};
		fields[field.field] = field.value;
		groups.set(field.environment, fields);
	}

	return Array.from(groups, ([environment, fields]) => {
		return {
			...(item.kind === "place" ? { key: item.key } : {}),
			collection: item.kind === "place" ? "places" : "universe",
			...(environment === undefined ? {} : { environment }),
			fields,
			kind: "addFields",
		};
	});
}
