import type { Result } from "@bedrock-rbx/ocale";

import { type } from "arktype";

import { asRobloxAssetId, asSha256Hex } from "../../types/ids.ts";
import type { Sha256Hex } from "../../types/ids.ts";
import type { PlaceDesiredInput } from "../flatten.ts";
import { copyDeclaredIcon, hashIconLocalesAsync, iconHashesEqual, iconMap } from "../icons.ts";
import { resolvePlaceId } from "../resolve-roblox-id.ts";
import { PLACE_MANAGED_METADATA_FIELDS } from "../resources.ts";
import type { PlaceDesiredState, ResourceCurrentState } from "../resources.ts";
import { OPTIONAL_POSITIVE_INTEGER } from "../schema.ts";
import type { ResolvedConfig } from "../schema.ts";
import { type FlattenedEntry, flattenEntries } from "./flatten-entries.ts";
import { sha256HexAsync } from "./hash.ts";
import type { BuildDesiredError, KindIo, ResourceKindModule } from "./module.ts";
import { readBytesAsync } from "./read-bytes.ts";

const OPTIONAL_STRING = "string | undefined";

const entrySchema = type({
	"description?": OPTIONAL_STRING,
	"displayName?": OPTIONAL_STRING,
	"filePath?": OPTIONAL_STRING,
	"icon?": iconMap.or("undefined"),
	"placeId?": "string.digits | undefined",
	"serverSize?": OPTIONAL_POSITIVE_INTEGER,
	"templatePlaceId?": "string.digits | undefined",
}).onUndeclaredKey("reject");

type PlaceMetadataField = (typeof PLACE_MANAGED_METADATA_FIELDS)[number];

/** Managed metadata fields with their non-`undefined` declared values. */
type PlaceMetadataPatch = {
	readonly [Field in PlaceMetadataField]?: NonNullable<PlaceDesiredState[Field]>;
};

/**
 * Select the managed metadata fields (`displayName`, `description`,
 * `serverSize`) the driver must `PATCH` to converge `current` onto `desired`.
 * A field is emitted only when it is declared (`!== undefined`) and either no
 * `current` is known (a create, where every declared field must be pushed) or
 * its value differs from the recorded state. Both drift detection
 * ({@link changedFieldsBetween}) and the place driver's `updateMask` builder
 * route through this single predicate so the two cannot diverge.
 *
 * @param desired - Desired place state from the resolved config.
 * @param current - Last-known state, or `undefined` on create.
 * @returns Partial state holding only the metadata fields to patch, in the
 *   fixed `PLACE_MANAGED_METADATA_FIELDS` order.
 */
export function changedPlaceMetadata(
	desired: PlaceDesiredState,
	current?: ResourceCurrentState<"place">,
): PlaceMetadataPatch {
	const patch: PlaceMetadataPatch = {};
	for (const field of PLACE_MANAGED_METADATA_FIELDS) {
		const value = desired[field];
		if (value !== undefined && value !== current?.[field]) {
			Object.assign(patch, { [field]: value });
		}
	}

	return patch;
}

/**
 * Whether the declared icon file differs from the recorded one, so the
 * driver must upload a new image instead of setting the recorded one.
 *
 * @param desired - Desired place state from the resolved config.
 * @param current - Last-known state, or `undefined` on create.
 * @returns `true` when the recorded image does not match the declared file.
 */
export function isPlaceIconImageChanged(
	desired: PlaceDesiredState,
	current: ResourceCurrentState<"place"> | undefined,
): boolean {
	return !iconHashesEqual(current?.iconFileHashes, desired.iconFileHashes);
}

/**
 * Whether the place icon needs a write: the place declares `icon` and either
 * has no recorded state yet, so even `none` must remove a live icon, moved to
 * another place ID, or its file hashes differ from the recorded ones.
 *
 * @param desired - Desired place state from the resolved config.
 * @param current - Last-known state, or `undefined` on create.
 * @returns `true` when the driver must upload, set or remove the icon.
 */
export function isPlaceIconChanged(
	desired: PlaceDesiredState,
	current: ResourceCurrentState<"place"> | undefined,
): boolean {
	// A create has no recorded place ID, so it counts as a moved place.
	return (
		"icon" in desired &&
		(current === undefined ||
			resolvePlaceId(current, current) !== resolvePlaceId(desired, current) ||
			isPlaceIconImageChanged(desired, current))
	);
}

/**
 * Whether the place stopped managing an icon it recorded: it no longer
 * declares `icon`, such as when it became the start place of a universe
 * that declares one, so the recorded icon must be forgotten.
 *
 * @param desired - Desired place state from the resolved config.
 * @param current - Last-known state.
 * @returns `true` when the state records an icon the config leaves unmanaged.
 */
export function isPlaceIconForgotten(
	desired: PlaceDesiredState,
	current: ResourceCurrentState<"place">,
): boolean {
	return !("icon" in desired) && "icon" in current;
}

function flatten(
	config: ResolvedConfig,
): ReadonlyArray<FlattenedEntry<PlaceDesiredInput, "place">> {
	return flattenEntries(config.places, {
		kind: "place",
		toLive: (key, entry): PlaceDesiredInput => {
			return {
				key,
				description: entry.description,
				displayName: entry.displayName,
				filePath: entry.filePath,
				kind: "place",
				...(entry.placeId === undefined ? {} : { placeId: asRobloxAssetId(entry.placeId) }),
				serverSize: entry.serverSize,
				...(entry.templatePlaceId === undefined
					? {}
					: { templatePlaceId: asRobloxAssetId(entry.templatePlaceId) }),
				...copyDeclaredIcon(entry),
			};
		},
	});
}

/**
 * Digest of the declared place file, or `undefined` for a config-only place.
 * A config-only entry never reaches the injected reader: there is no file to
 * publish, so there is nothing to hash and no read to fail on.
 *
 * @param input - The flattened place entry.
 * @param io - I/O surface carrying the injected `readFile` function.
 * @returns `Ok` with the digest or `undefined`, or the read failure.
 */
async function hashPlaceFileAsync(
	input: PlaceDesiredInput,
	io: KindIo,
): Promise<Result<Sha256Hex | undefined, BuildDesiredError>> {
	const { filePath } = input;
	if (filePath === undefined) {
		return { data: undefined, success: true };
	}

	const read = await readBytesAsync({ key: input.key, filePath }, io);
	if (!read.success) {
		return read;
	}

	return { data: asSha256Hex(await sha256HexAsync(read.data)), success: true };
}

async function hashPlaceIconAsync(
	input: PlaceDesiredInput,
	io: KindIo,
): Promise<Result<Record<"en-us", Sha256Hex> | undefined, BuildDesiredError>> {
	return input.icon === undefined
		? { data: undefined, success: true }
		: hashIconLocalesAsync({ key: input.key, icon: input.icon }, io);
}

async function normalizeAsync(
	input: PlaceDesiredInput,
	io: KindIo,
): Promise<Result<PlaceDesiredState, BuildDesiredError>> {
	const hashed = await hashPlaceFileAsync(input, io);
	if (!hashed.success) {
		return hashed;
	}

	const iconFileHashes = await hashPlaceIconAsync(input, io);
	if (!iconFileHashes.success) {
		return iconFileHashes;
	}

	return {
		data: {
			...copyDeclaredIcon(input),
			...(iconFileHashes.data === undefined ? {} : { iconFileHashes: iconFileHashes.data }),
			key: input.key,
			description: input.description,
			displayName: input.displayName,
			fileHash: hashed.data,
			filePath: input.filePath,
			kind: "place",
			...(input.placeId === undefined ? {} : { placeId: input.placeId }),
			serverSize: input.serverSize,
			...(input.templatePlaceId === undefined
				? {}
				: { templatePlaceId: input.templatePlaceId }),
		},
		success: true,
	};
}

function changedFieldsBetween(
	desired: PlaceDesiredState,
	current: ResourceCurrentState<"place">,
): ReadonlyArray<string> {
	return [
		...(desired.fileHash === current.fileHash ? [] : ["fileHash"]),
		...(desired.filePath === current.filePath ? [] : ["filePath"]),
		...(resolvePlaceId(desired, current) === resolvePlaceId(current, current)
			? []
			: ["placeId"]),
		...Object.keys(changedPlaceMetadata(desired, current)),
		...(isPlaceIconChanged(desired, current) || isPlaceIconForgotten(desired, current)
			? ["icon"]
			: []),
	];
}

function fieldsEqual(desired: PlaceDesiredState, current: ResourceCurrentState<"place">): boolean {
	return changedFieldsBetween(desired, current).length === 0;
}

/**
 * Resource-kind module for Roblox places. Owns the entry schema,
 * flattening, file-hash normalization, and drift-equality for the `place`
 * kind.
 */
export const placeKind: ResourceKindModule<"place"> = {
	assertRetirable() {
		return { data: undefined, success: true };
	},
	changedFieldsBetween,
	entrySchema,
	fieldsEqual,
	flatten,
	kind: "place",
	normalize: normalizeAsync,
} satisfies ResourceKindModule<"place">;
