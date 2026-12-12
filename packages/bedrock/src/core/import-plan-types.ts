import type { RobloxAssetId } from "../types/ids.ts";
import type { ConfigEdit, EditValue } from "./config-editor/edit-config.ts";
import type { ImportKind } from "./import-current.ts";
import type { LiveSnapshot } from "./live-state.ts";
import type { Config } from "./schema.ts";
import type { BedrockState } from "./state.ts";

/**
 * Kind of a live item an import lists: a Kind whose overlay entries accept
 * `importId`, or a place, which an overlay adopts by `placeId`.
 *
 * @since 0.5.0
 */
export type ImportItemKind = "place" | ImportKind;

/**
 * A Kind an import can be limited to: an importable Kind, or the universe,
 * which has nothing importable yet.
 */
export type ImportReadKind = "universe" | ImportItemKind;

/**
 * Where the icon file of a selected item comes from.
 *
 * - `download`: the stored icon, downloaded to `path`.
 * - `userFile`: a file the user supplies at `path`. The import then declares
 *   `iconBaseline: "accept-local-file"`, because the file is the user's
 *   claim, not a verified copy.
 *
 * @since 0.5.0
 */
export interface ImportIcon {
	/** Repository path of the icon file. */
	readonly path: string;
	/** Who made the file. */
	readonly source: "download" | "userFile";
}

/**
 * One live item to import.
 *
 * @since 0.5.0
 */
export interface ImportSelection {
	/** Key to write instead of the suggested one. */
	readonly key?: string;
	/**
	 * The item's icon file. Defaults to the stored icon downloaded to
	 * `.bedrock/assets/<collection>/<key>.png`.
	 */
	readonly icon?: ImportIcon;
	/** Kind of the item. */
	readonly kind: ImportItemKind;
	/**
	 * The live item each other Environment links the Key to, by Environment
	 * name. Each writes an `importId` line (`placeId` for a place) on that
	 * Environment's overlay; an Environment left out creates the item on its
	 * next deploy.
	 */
	readonly links?: Readonly<Record<string, RobloxAssetId>>;
	/** Roblox ID of the item. */
	readonly robloxId: RobloxAssetId;
}

/**
 * One live item, named by Kind and Roblox ID.
 *
 * @since 0.5.0
 */
export interface ImportTarget {
	/** Kind of the item. */
	readonly kind: ImportItemKind;
	/** Roblox ID of the item. */
	readonly robloxId: RobloxAssetId;
}

/**
 * Kind of a tracked resource whose unmanaged fields an import can adopt.
 *
 * @since 0.5.3
 */
export type AdoptKind = "place" | "universe";

/**
 * A tracked universe or place whose unmanaged fields to adopt.
 *
 * @since 0.5.3
 */
export interface AdoptSelection {
	/**
	 * What the icon download found: `write` (the default) declares the icon,
	 * `same` means the live icon matches the root's file, so nothing is
	 * written, and `notDownloaded` means it could not be downloaded.
	 */
	readonly icon?: "notDownloaded" | "same" | "write";
	/** Kind of the resource. */
	readonly kind: AdoptKind;
	/** Roblox ID of the universe or place. */
	readonly robloxId: RobloxAssetId;
}

/**
 * A universe or place whose unmanaged fields to adopt.
 *
 * @since 0.5.3
 */
export type AdoptTarget = Pick<AdoptSelection, "kind" | "robloxId">;

/**
 * What an adopt does with one field.
 *
 * - `adopt`: writes the live value.
 * - `declared`: config already declares the field, so it is not changed.
 * - `noLiveValue`: Roblox holds no value, so nothing is written.
 * - `notDownloaded`: the live icon could not be downloaded.
 * - `placeholder`: the live value is a redaction placeholder.
 * - `sameIcon`: the live icon matches the root's icon file.
 * - `startPlaceIcon`: the start place's icon is the experience icon, which
 *   is adopted as the universe's `icon`.
 * - `unspecified`: Roblox reports the visibility as unspecified.
 *
 * @since 0.5.3
 */
export type AdoptFieldStatus =
	| "adopt"
	| "declared"
	| "noLiveValue"
	| "notDownloaded"
	| "placeholder"
	| "sameIcon"
	| "startPlaceIcon"
	| "unspecified";

/**
 * One field of an adopted resource.
 *
 * @since 0.5.3
 */
export type AdoptField =
	| {
			/**
			 * Environment whose overlay receives the field; absent for the
			 * root.
			 */
			readonly environment?: string;
			/** Field name. */
			readonly field: string;
			/** The field is written. */
			readonly status: "adopt";
			/** The value written. */
			readonly value: EditValue;
	  }
	| {
			/** Field name. */
			readonly field: string;
			/** Why the field is not written. */
			readonly status: Exclude<AdoptFieldStatus, "adopt">;
	  };

/**
 * The live icon an adopt downloads.
 *
 * @since 0.5.3
 */
export interface AdoptIcon {
	/** Roblox asset ID of the live icon. */
	readonly assetId: RobloxAssetId;
	/**
	 * The root's icon file. Set when the root declares an icon: the
	 * overlay `icon` is written only when the live bytes differ from it.
	 */
	readonly compareWith?: string;
	/** Repository path for the downloaded file. */
	readonly path: string;
}

/**
 * A tracked universe or place of the source Environment, with what an
 * adopt of its unmanaged fields writes.
 *
 * @since 0.5.3
 */
export interface AdoptItem {
	/** Key of the place entry, or `universe`. */
	readonly key: string;
	/** Name shown on Roblox. */
	readonly name: string;
	/** Every adoptable field, in field order. */
	readonly fields: ReadonlyArray<AdoptField>;
	/** The live icon to download, when the icon is adopted. */
	readonly icon: AdoptIcon | undefined;
	/** Kind of the resource. */
	readonly kind: AdoptKind;
	/** `true` when the source Environment redacts. Absent otherwise. */
	readonly redacted?: true;
	/** Roblox ID of the universe or place. */
	readonly robloxId: RobloxAssetId;
}

/**
 * Input to `planImport`.
 *
 * @since 0.5.0
 */
export interface ImportPlanInput {
	/**
	 * Tracked universe and places whose unmanaged fields to adopt. Only
	 * fields the config does not declare for the Environment are written.
	 */
	readonly adopt?: ReadonlyArray<AdoptSelection>;
	/** The project config, as authored. */
	readonly config: Config;
	/** The Environment whose live items are imported. */
	readonly environment: string;
	/**
	 * Live lists of the other Environments' universes, by Environment name.
	 * Selections are linked only in these Environments.
	 */
	readonly linkLive?: Readonly<Record<string, LiveSnapshot>>;
	/** Live lists of the source Environment's universe. */
	readonly live: LiveSnapshot;
	/** The items to import. */
	readonly selections?: ReadonlyArray<ImportSelection>;
	/**
	 * Saved State per Environment. A missing Environment counts as holding
	 * no State.
	 */
	readonly states?: Readonly<Record<string, BedrockState | undefined>>;
	/**
	 * Tracked items to stop tracking. Each writes `retired: "untrack"` on the
	 * root entry of the Key that tracks it; an item no Key tracks is skipped.
	 */
	readonly untrack?: ReadonlyArray<ImportTarget>;
}

/**
 * The stored icon of a live item, and where to download it.
 *
 * @since 0.5.0
 */
export interface ImportItemIcon {
	/** Roblox asset ID of the stored icon. */
	readonly assetId: RobloxAssetId;
	/** Suggested repository path for the downloaded file. */
	readonly path: string;
}

/**
 * Why a selected item cannot be imported.
 *
 * `"placeNotLinked"` is no longer produced: a place left unlinked in another
 * Environment is imported, and a deploy there provisions it.
 *
 * @since 0.5.0
 */
export type ImportRefusalReason =
	| "defaultImage"
	| "iconFileExists"
	| "invalidKey"
	| "keyTaken"
	| "linkUnavailable"
	| "notLive"
	| "onlyOneEnvironment"
	| "placeholder"
	| "placeNotLinked"
	| "tracked"
	| "untracked";

/**
 * A selected item that cannot be imported.
 *
 * @since 0.5.0
 */
export interface ImportRefusal {
	/** Kind of the selection. */
	readonly kind: ImportReadKind;
	/** What to tell the user. */
	readonly message: string;
	/** Why the item cannot be imported. */
	readonly reason: ImportRefusalReason;
	/** Roblox ID of the selection. */
	readonly robloxId: RobloxAssetId;
}

/**
 * One live item of the source Environment.
 *
 * @since 0.5.0
 */
export interface ImportItem {
	/** Suggested Key, or the Key that tracks the item. */
	readonly key: string;
	/** Name shown on Roblox. */
	readonly name: string;
	/**
	 * The stored icon, or `undefined` when the item uses the Roblox default
	 * image.
	 */
	readonly icon: ImportItemIcon | undefined;
	/** Kind of the item. */
	readonly kind: ImportItemKind;
	/**
	 * `true` when the source Environment redacts the item: once imported,
	 * its next deploy there replaces the live name, description, icon and
	 * price with placeholders. Absent otherwise.
	 */
	readonly redacted?: true;
	/** Roblox ID of the item. */
	readonly robloxId: RobloxAssetId;
	/** Set on the universe's root place. */
	readonly root?: true;
	/** Key that already tracks the item in the source Environment. */
	readonly trackedBy: string | undefined;
	/**
	 * Why the item cannot be imported yet, when it cannot: it exists only in
	 * the source Environment, so its next deploy would create it in every
	 * other Environment. Absent when the item can be imported.
	 */
	readonly unavailable?: ImportRefusal;
}

/**
 * One field where a linked live item differs from config.
 *
 * @since 0.5.0
 */
export interface ImportFieldDifference {
	/**
	 * Value in config. For `icon`, the path of the icon file the import
	 * writes.
	 */
	readonly config: unknown;
	/** Field name. */
	readonly field: string;
	/** Value read from Roblox. For `icon`, the stored icon's asset ID. */
	readonly live: unknown;
}

/**
 * An untracked live item of another Environment that a Key can be linked
 * to.
 *
 * @since 0.5.0
 */
export interface ImportLinkCandidate {
	/** Name shown on Roblox. */
	readonly name: string;
	/**
	 * Fields where the live item differs from the entry the import writes,
	 * in field order. The next deploy in that Environment applies the
	 * config values.
	 */
	readonly differences: ReadonlyArray<ImportFieldDifference>;
	/** Roblox ID of the item. */
	readonly robloxId: RobloxAssetId;
}

/**
 * How one imported Key can be linked in one other Environment.
 *
 * @since 0.5.0
 */
export interface ImportLink {
	/** Key the item is written under. */
	readonly key: string;
	/** Untracked live items of the same Kind in that Environment. */
	readonly candidates: ReadonlyArray<ImportLinkCandidate>;
	/** The other Environment. */
	readonly environment: string;
	/** Kind of the item. */
	readonly kind: ImportItemKind;
	/**
	 * Roblox ID the selection links to, or `undefined` when it is left
	 * unlinked; the next deploy in that Environment then creates the item.
	 */
	readonly linked: RobloxAssetId | undefined;
	/** Roblox ID of the item in the source Environment. */
	readonly robloxId: RobloxAssetId;
	/**
	 * The one candidate with the same name once each Environment's
	 * display-name prefix is removed, or `undefined` when there is none or
	 * more than one.
	 */
	readonly suggested: RobloxAssetId | undefined;
}

/**
 * What `planImport` found.
 *
 * @since 0.5.0
 */
export interface ImportPlan {
	/**
	 * The tracked universe and the places the config declares for the
	 * source Environment, with what an adopt would write.
	 */
	readonly adoptable: ReadonlyArray<AdoptItem>;
	/** The adopt selections that were planned, in selection order. */
	readonly adopted: ReadonlyArray<AdoptItem>;
	/** Config changes for the importable selections, in selection order. */
	readonly edits: ReadonlyArray<ConfigEdit>;
	/**
	 * Every live item, in Kind order: game passes, products, badges, places.
	 */
	readonly items: ReadonlyArray<ImportItem>;
	/**
	 * How each importable selection links in each other Environment of
	 * `linkLive`: grouped by Environment in config order, then in selection
	 * order.
	 */
	readonly links: ReadonlyArray<ImportLink>;
	/** Selections that cannot be imported, in selection order. */
	readonly refused: ReadonlyArray<ImportRefusal>;
}
