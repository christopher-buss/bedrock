import type { OpenCloudError } from "@bedrock-rbx/ocale";

import { importIconPath } from "../core/import-key.ts";
import type {
	ImportIcon,
	ImportItem,
	ImportItemKind,
	ImportRefusal,
	ImportSelection,
} from "../core/import-plan-types.ts";
import type { DriverRegistry, ResourceDriver } from "../ports/resource-driver.ts";
import type { RobloxAssetId } from "../types/ids.ts";
import type { ImportLive, LiveItems } from "./read-import-live.ts";

/** An item whose stored icon could not be downloaded. */
export interface IconFallback {
	/** Key of the entry. */
	readonly key: string;
	/** Why the download failed, when Roblox said. */
	readonly cause: OpenCloudError | undefined;
	/** Kind of the item. */
	readonly kind: ImportItemKind;
	/** Where the user must put the icon file. */
	readonly path: string;
	/** Roblox ID of the item. */
	readonly robloxId: RobloxAssetId;
}

/** Checks and writes the icon files. */
interface IconWriter {
	/** Whether a file is at `path`. */
	readonly fileExists: (path: string) => Promise<boolean>;
	/** Writes the file at `path`. */
	readonly writeFile: (path: string, contents: string | Uint8Array) => Promise<void>;
}

interface DownloadedIcon {
	readonly cause: OpenCloudError | undefined;
	readonly item: ImportItem;
	readonly path: string;
	readonly source: "exists" | ImportIcon["source"];
}

/**
 * The refusal of an item whose icon path already holds a file.
 *
 * @param item - Key, Kind and Roblox ID of the item.
 * @param file - The icon path, and whether a different Key would avoid it.
 * @returns The `iconFileExists` refusal.
 */
export function existingFileRefusal(
	{ key, kind, robloxId }: Pick<ImportRefusal, "kind" | "robloxId"> & { readonly key: string },
	{ path, rekey }: { readonly path: string; readonly rekey: boolean },
): ImportRefusal {
	const choose = rekey ? ", or choose a different Key" : "";
	return {
		kind,
		message: `'${key}': a file already exists at ${path}. Move or delete it${choose}; bedrock import does not overwrite files.`,
		reason: "iconFileExists",
		robloxId,
	};
}

/**
 * Download the stored icons of the selected untracked items. An item whose
 * icon cannot be downloaded falls back to a file the user supplies. An item
 * whose icon path already holds a file is refused; the file is never
 * overwritten.
 *
 * @param options - Checks and writes the icon files.
 * @param inputs - Listed items, live items, Drivers and selections.
 * @returns The fallbacks, the refused items, the written paths, and the
 *   other selections with their icon files.
 */
export async function downloadIconsAsync(
	options: IconWriter,
	{
		items,
		live,
		registry,
		selections,
	}: {
		readonly items: ReadonlyArray<ImportItem>;
		readonly live: ImportLive;
		readonly registry: DriverRegistry;
		readonly selections: ReadonlyArray<ImportSelection>;
	},
): Promise<{
	readonly fallbacks: ReadonlyArray<IconFallback>;
	readonly refused: ReadonlyArray<ImportRefusal>;
	readonly selections: ReadonlyArray<ImportSelection>;
	readonly written: ReadonlyArray<string>;
}> {
	const targets = downloadTargets(selections, items);
	const icons = await downloadAllAsync(options, { live, registry, targets });
	const fallbacks = [...icons.values()]
		.filter(({ source }) => source === "userFile")
		.map(({ cause, item: { key, kind, robloxId }, path }) => {
			return { key, cause, kind, path, robloxId };
		});
	const all = [...icons.values()];
	return {
		fallbacks,
		refused: all
			.filter(({ source }) => source === "exists")
			.map(({ item, path }) => existingFileRefusal(item, { path, rekey: true })),
		selections: withIcons(selections, icons),
		written: all.filter(({ source }) => source === "download").map(({ path }) => path),
	};
}

function selectionKey({ kind, robloxId }: Pick<ImportSelection, "kind" | "robloxId">): string {
	return `${kind}:${robloxId}`;
}

function withIcons(
	selections: ReadonlyArray<ImportSelection>,
	icons: ReadonlyMap<string, DownloadedIcon>,
): ReadonlyArray<ImportSelection> {
	return selections.flatMap((selection) => {
		const icon = icons.get(selectionKey(selection));
		if (icon === undefined) {
			return [selection];
		}

		return icon.source === "exists"
			? []
			: [{ ...selection, icon: { path: icon.path, source: icon.source } }];
	});
}

function downloadTargets(
	selections: ReadonlyArray<ImportSelection>,
	items: ReadonlyArray<ImportItem>,
): ReadonlyMap<string, ImportItem> {
	const targets = new Map<string, ImportItem>();
	for (const selection of selections) {
		const item = items.find((one) => selectionKey(one) === selectionKey(selection));
		if (item?.trackedBy === undefined && item?.icon !== undefined) {
			const key = selection.key ?? item.key;
			targets.set(selectionKey(item), {
				...item,
				key,
				icon: { ...item.icon, path: importIconPath(item.kind, key) },
			});
		}
	}

	return targets;
}

async function downloadKindAsync<K extends ImportItemKind>(
	options: IconWriter,
	{
		driver,
		kind,
		live,
		targets,
	}: {
		readonly driver: ResourceDriver<K>;
		readonly kind: K;
		readonly live: LiveItems<K>;
		readonly targets: ReadonlyMap<string, ImportItem>;
	},
): Promise<ReadonlyArray<readonly [string, DownloadedIcon]>> {
	const icons: Array<readonly [string, DownloadedIcon]> = [];
	for (const [robloxId, state] of live) {
		const key = selectionKey({ kind, robloxId });
		const item = targets.get(key);
		if (item?.icon === undefined) {
			continue;
		}

		const { path } = item.icon;
		if (await options.fileExists(path)) {
			icons.push([key, { cause: undefined, item, path, source: "exists" }]);
			continue;
		}

		const stored = await driver.readIcon?.(state);
		if (stored?.success === true && stored.data !== undefined) {
			await options.writeFile(path, stored.data);
			icons.push([key, { cause: undefined, item, path, source: "download" }]);
		} else {
			const cause = stored?.success === false ? stored.err : undefined;
			icons.push([key, { cause, item, path, source: "userFile" }]);
		}
	}

	return icons;
}

async function downloadAllAsync(
	options: IconWriter,
	{
		live,
		registry,
		targets,
	}: {
		readonly live: ImportLive;
		readonly registry: DriverRegistry;
		readonly targets: ReadonlyMap<string, ImportItem>;
	},
): Promise<ReadonlyMap<string, DownloadedIcon>> {
	return new Map([
		...(await downloadKindAsync(options, {
			driver: registry.badge,
			kind: "badge",
			live: live.badge,
			targets,
		})),
		...(await downloadKindAsync(options, {
			driver: registry.developerProduct,
			kind: "developerProduct",
			live: live.developerProduct,
			targets,
		})),
		...(await downloadKindAsync(options, {
			driver: registry.gamePass,
			kind: "gamePass",
			live: live.gamePass,
			targets,
		})),
		...(await downloadKindAsync(options, {
			driver: registry.place,
			kind: "place",
			live: live.place,
			targets,
		})),
	]);
}
