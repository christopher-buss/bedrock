import type { AssetsClient } from "@bedrock-rbx/ocale/assets";

import type { PlaceOutputs, UniverseOutputs } from "../core/resources.ts";
import type { ResourceDriver } from "../ports/resource-driver.ts";
import { asRobloxAssetId, type RobloxAssetId } from "../types/ids.ts";
import { iconReader } from "./download-icon.ts";

/**
 * Give a place or universe Driver `readIcon`, which downloads the live icon
 * (for a universe, the experience icon of its start place).
 *
 * @template K - Kind read by the Driver.
 * @param assets - Asset delivery client, if the Driver was given one.
 * @returns `readIcon`, or nothing without a client.
 */
export function liveIconReader<K extends "place" | "universe">(
	assets: AssetsClient | undefined,
): Pick<ResourceDriver<K>, "readIcon"> {
	return iconReader<K>(assets, (live) => live.outputs.iconAssetIds?.["en-us"]);
}

/**
 * The icon outputs of a place.
 *
 * @param iconAssetId - The image set as the place icon, if any.
 * @returns The outputs, empty without an icon.
 */
export function placeIconOutputs(
	iconAssetId: RobloxAssetId | undefined,
): Pick<PlaceOutputs, "iconAssetIds"> {
	return iconAssetId === undefined ? {} : { iconAssetIds: { "en-us": iconAssetId } };
}

/**
 * The icon outputs of a universe, set on its start place.
 *
 * @param iconAssetId - The image set as the experience icon, if any.
 * @param startPlaceId - The start place that shows the icon.
 * @returns The outputs, empty without an icon.
 */
export function experienceIconOutputs(
	iconAssetId: RobloxAssetId | undefined,
	startPlaceId: string,
): Pick<UniverseOutputs, "iconAssetIds" | "iconStartPlaceId"> {
	return iconAssetId === undefined
		? {}
		: {
				iconAssetIds: { "en-us": iconAssetId },
				iconStartPlaceId: asRobloxAssetId(startPlaceId),
			};
}
