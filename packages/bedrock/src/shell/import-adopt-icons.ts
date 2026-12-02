import type { OpenCloudError, Result } from "@bedrock-rbx/ocale";

import { isDeepStrictEqual } from "node:util";

import type {
	AdoptIcon,
	AdoptItem,
	AdoptSelection,
	ImportRefusal,
} from "../core/import-plan-types.ts";
import type { DriverRegistry } from "../ports/resource-driver.ts";
import type { ImportLive } from "./read-import-live.ts";

/** A universe or place whose unmanaged fields to adopt. */
export type AdoptTarget = Pick<AdoptSelection, "kind" | "robloxId">;

/** What {@link adoptIconsAsync} did. */
export interface AdoptedIcons {
	/** Targets whose icon path already holds a file. */
	readonly refused: ReadonlyArray<ImportRefusal>;
	/** The other targets, with what the icon download found. */
	readonly selections: ReadonlyArray<AdoptSelection>;
	/** Paths of the icon files written. */
	readonly written: ReadonlyArray<string>;
}

/** Reads, checks and writes the icon files. */
interface AdoptIconFiles {
	/** Whether a file is at `path`. */
	readonly fileExists: (path: string) => Promise<boolean>;
	/** Reads the root's icon file, to compare it with the live icon. */
	readonly readFile: (path: string) => Promise<Uint8Array>;
	/** Writes the file at `path`. */
	readonly writeFile: (path: string, contents: string | Uint8Array) => Promise<void>;
}

/** Downloads the live icon of one universe or place. */
type IconRead = () => Promise<Result<Uint8Array | undefined, OpenCloudError> | undefined>;

/** What the download of one adopted icon found. */
interface IconOutcome {
	readonly icon: "exists" | "notDownloaded" | "same" | "write";
	readonly item: AdoptItem;
	readonly path: string;
}

/**
 * Download the live icons of the adopted universe and places. An icon is
 * written only when the root declares none, or when its live bytes differ
 * from the root's file; a target whose icon path already holds a file is
 * refused, and the file is never overwritten.
 *
 * @param files - Reads, checks and writes the icon files.
 * @param inputs - Adoptable items, live items, Drivers and the targets.
 * @returns The refused targets, the other selections and the written paths.
 */
export async function adoptIconsAsync(
	files: AdoptIconFiles,
	{
		adoptable,
		live,
		registry,
		targets,
	}: {
		readonly adoptable: ReadonlyArray<AdoptItem>;
		readonly live: ImportLive;
		readonly registry: DriverRegistry;
		readonly targets: ReadonlyArray<AdoptTarget>;
	},
): Promise<AdoptedIcons> {
	const outcomes = await iconOutcomesAsync(files, {
		reads: iconReads(registry, live),
		wanted: wantedIcons(adoptable, targets),
	});
	const refused: Array<ImportRefusal> = [];
	const selections: Array<AdoptSelection> = [];
	for (const target of targets) {
		const outcome = outcomes.get(keyOf(target));
		if (outcome === undefined) {
			selections.push(target);
		} else if (outcome.icon === "exists") {
			refused.push(existingFileRefusal(outcome.item, outcome.path));
		} else {
			selections.push({ ...target, icon: outcome.icon });
		}
	}

	const written = [...outcomes.values()].filter(({ icon }) => icon === "write");
	return { refused, selections, written: written.map(({ path }) => path) };
}

function keyOf({ kind, robloxId }: AdoptTarget): string {
	return `${kind}:${robloxId}`;
}

function wantedIcons(
	adoptable: ReadonlyArray<AdoptItem>,
	targets: ReadonlyArray<AdoptTarget>,
): ReadonlyMap<string, AdoptItem> {
	const keys = new Set(targets.map(keyOf));
	return new Map(
		adoptable.filter((item) => keys.has(keyOf(item))).map((item) => [keyOf(item), item]),
	);
}

function iconReads(registry: DriverRegistry, live: ImportLive): ReadonlyMap<string, IconRead> {
	const universes = Array.from(live.universe ?? [], ([robloxId, state]) => {
		async function readAsync(): ReturnType<IconRead> {
			return registry.universe.readIcon?.(state);
		}

		return [keyOf({ kind: "universe", robloxId }), readAsync] as const;
	});
	const places = Array.from(live.place, ([robloxId, state]) => {
		async function readAsync(): ReturnType<IconRead> {
			return registry.place.readIcon?.(state);
		}

		return [keyOf({ kind: "place", robloxId }), readAsync] as const;
	});
	return new Map([...universes, ...places]);
}

function bytesOf(
	stored: Result<Uint8Array | undefined, OpenCloudError> | undefined,
): Uint8Array | undefined {
	return stored?.success === true ? stored.data : undefined;
}

async function sameAsRootAsync(
	files: AdoptIconFiles,
	{ bytes, path }: { readonly bytes: Uint8Array; readonly path: string },
): Promise<boolean> {
	try {
		return isDeepStrictEqual(new Uint8Array(await files.readFile(path)), new Uint8Array(bytes));
	} catch {
		return false;
	}
}

async function iconOutcomeAsync(
	files: AdoptIconFiles,
	{ bytes, icon }: { readonly bytes: Uint8Array | undefined; readonly icon: AdoptIcon },
): Promise<IconOutcome["icon"]> {
	if (bytes === undefined) {
		return "notDownloaded";
	}

	const root = icon.compareWith;
	if (root !== undefined && (await sameAsRootAsync(files, { bytes, path: root }))) {
		return "same";
	}

	if (await files.fileExists(icon.path)) {
		return "exists";
	}

	await files.writeFile(icon.path, bytes);
	return "write";
}

async function iconOutcomesAsync(
	files: AdoptIconFiles,
	{
		reads,
		wanted,
	}: {
		readonly reads: ReadonlyMap<string, IconRead>;
		readonly wanted: ReadonlyMap<string, AdoptItem>;
	},
): Promise<ReadonlyMap<string, IconOutcome>> {
	const outcomes = new Map<string, IconOutcome>();
	for (const [key, read] of reads) {
		const item = wanted.get(key);
		if (item?.icon === undefined) {
			continue;
		}

		const { icon } = item;
		const outcome = await iconOutcomeAsync(files, { bytes: bytesOf(await read()), icon });
		outcomes.set(key, { icon: outcome, item, path: icon.path });
	}

	return outcomes;
}

function existingFileRefusal({ key, kind, robloxId }: AdoptItem, path: string): ImportRefusal {
	return {
		kind,
		message: `'${key}': a file already exists at ${path}. Move or delete it; bedrock import does not overwrite files.`,
		reason: "iconFileExists",
		robloxId,
	};
}
