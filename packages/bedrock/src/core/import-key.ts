import type { RobloxAssetId } from "../types/ids.ts";
import { IMPORT_COLLECTIONS } from "./import-kinds.ts";
import type { ImportItemKind } from "./import-plan-types.ts";
import { extractDisplayNamePrefix } from "./migrate/extract-display-name-prefix.ts";
import type { Config } from "./schema.ts";
import type { BedrockState } from "./state.ts";

const KIND_SLUGS: Readonly<Record<ImportItemKind, string>> = {
	badge: "badge",
	developerProduct: "developer-product",
	gamePass: "game-pass",
	place: "place",
};

/**
 * Repository path for the icon file of an imported entry.
 *
 * @param kind - Kind of the entry.
 * @param key - Key of the entry.
 * @returns `.bedrock/assets/<collection>/<key>.png`.
 */
export function importIconPath(kind: ImportItemKind, key: string): string {
	return `.bedrock/assets/${IMPORT_COLLECTIONS[kind]}/${key}.png`;
}

/**
 * Suggest a Key for a live item: the name without its display-name prefix,
 * kebab-cased, suffixed `-2`, `-3` while the Key is taken. A name with no
 * letters or digits gives `<kind>-<id>`.
 *
 * @param item - Kind, name on Roblox and Roblox ID of the item.
 * @param taken - Keys already in use.
 * @returns The suggested Key.
 */
export function suggestImportKey(
	{
		name,
		...item
	}: { readonly kind: ImportItemKind; readonly name: string; readonly robloxId: RobloxAssetId },
	taken: ReadonlySet<string>,
): string {
	const base = baseKey(name, item);
	let key = base;
	let suffix = 2;
	while (taken.has(key)) {
		key = `${base}-${String(suffix)}`;
		suffix += 1;
	}

	return key;
}

/**
 * Keys an import of one Kind cannot use: the root entries of its config
 * collection and the Keys of that Kind in every Environment's State.
 *
 * @param input - Config and saved State per Environment.
 * @param kind - Kind of the import.
 * @returns The Keys in use; the caller adds the Keys it hands out.
 */
export function takenKeys(
	input: {
		readonly config: Config;
		readonly states?: Readonly<Record<string, BedrockState | undefined>>;
	},
	kind: ImportItemKind,
): Set<string> {
	const taken = new Set(Object.keys(input.config[IMPORT_COLLECTIONS[kind]] ?? {}));
	const states = Object.values(input.states ?? {});
	for (const state of states) {
		const resources = state?.resources ?? [];
		for (const resource of resources) {
			if (resource.kind === kind) {
				taken.add(resource.key);
			}
		}
	}

	return taken;
}

function baseKey(
	name: string,
	{ kind, robloxId }: { readonly kind: ImportItemKind; readonly robloxId: RobloxAssetId },
): string {
	const kebab = extractDisplayNamePrefix(name)
		.body.normalize("NFKD")
		.replaceAll(/([a-z\d])([A-Z])/g, "$1-$2")
		.toLowerCase()
		.replaceAll(/[^a-z\d]+/g, "-")
		.replaceAll(/^-|-$/g, "");
	return kebab === "" ? `${KIND_SLUGS[kind]}-${robloxId}` : kebab;
}
