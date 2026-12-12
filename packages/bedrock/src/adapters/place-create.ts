import type { OpenCloudError, Result } from "@bedrock-rbx/ocale";
import type { PlacesClient } from "@bedrock-rbx/ocale/places";

import type { PlaceDesiredState, ResourceCurrentState } from "../core/resources.ts";
import { DEFAULT_TEMPLATE_PLACE_ID } from "../core/template-place.ts";
import { UnconfirmedPlaceCreateError } from "../core/unconfirmed-place-create.ts";
import { isUnknownCreateOutcome } from "../core/unknown-create-outcome.ts";
import type { ResourceApplyContext } from "../ports/resource-driver.ts";
import { asRobloxAssetId, type RobloxAssetId } from "../types/ids.ts";
import { createRequestOptions } from "./create-request-options.ts";

/** What a place create needs. */
export interface PlaceCreateInputs {
	/** Apply context of the create. */
	readonly context: ResourceApplyContext | undefined;
	/** Desired state of the place. */
	readonly desired: PlaceDesiredState;
	/**
	 * Publish the place's file (when it declares one), then apply its
	 * metadata and icon, all to `placeId`.
	 */
	readonly publish: (inputs: {
		readonly current: ResourceCurrentState<"place"> | undefined;
		readonly desired: PlaceDesiredState;
		readonly placeId: RobloxAssetId;
	}) => Promise<PlaceResult>;
}

type PlaceResult = Result<ResourceCurrentState<"place">, OpenCloudError>;

/**
 * Create a place. An adopted place is published to the ID it names. A
 * provisioned place (no `placeId`) is first copied from its
 * `templatePlaceId` (Roblox's Baseplate when absent) and gets its metadata
 * and icon; its file is then published over the template content. The new
 * place is reported through `onCreated` right after the create and again
 * before that publish, so a failure in any later step still leaves its ID in
 * State.
 *
 * @param deps - Places client and the universe that owns the place.
 * @param inputs - The desired state, the apply context, and the publish step.
 * @returns `Ok` with the Current state of the place, or the first failure:
 *   an {@link UnconfirmedPlaceCreateError} when the create ended without a
 *   known result, so Roblox may have made the place.
 */
export async function createPlaceAsync(
	{ client, universeId }: { readonly client: PlacesClient; readonly universeId: RobloxAssetId },
	{ context, desired, publish }: PlaceCreateInputs,
): Promise<PlaceResult> {
	if (desired.placeId !== undefined) {
		return publish({ current: undefined, desired, placeId: desired.placeId });
	}

	const created = await sendCreateAsync({ client, universeId }, { context, desired });
	if (!created.success) {
		return created;
	}

	const placeId = created.data;
	await context?.onCreated?.(createdPlace(desired, placeId));
	const template = await publish({
		current: undefined,
		desired: { ...desired, fileHash: undefined, filePath: undefined },
		placeId,
	});
	if (!template.success || desired.filePath === undefined) {
		return template;
	}

	await context?.onCreated?.(template.data);
	return publish({ current: template.data, desired, placeId });
}

/**
 * The Current state of a place the create has just made: its ID, and none of
 * the fields the rest of the apply sets, so a later Diff still plans them.
 *
 * @param desired - The desired state of the place.
 * @param placeId - The ID Roblox gave the new place.
 * @returns The Current state to record before the rest of the apply.
 */
function createdPlace(
	desired: PlaceDesiredState,
	placeId: RobloxAssetId,
): ResourceCurrentState<"place"> {
	return {
		key: desired.key,
		description: undefined,
		displayName: undefined,
		fileHash: undefined,
		filePath: undefined,
		kind: "place",
		outputs: { placeId, versionNumber: undefined },
		serverSize: undefined,
	};
}

/**
 * Send the create of a provisioned place, copying its template.
 *
 * @param deps - Places client and the universe that owns the place.
 * @param inputs - The desired state and the apply context of the create.
 * @returns `Ok` with the new place ID, or the failure: an
 *   {@link UnconfirmedPlaceCreateError} when Roblox may have made the place.
 */
async function sendCreateAsync(
	{ client, universeId }: { readonly client: PlacesClient; readonly universeId: RobloxAssetId },
	{ context, desired }: Pick<PlaceCreateInputs, "context" | "desired">,
): Promise<Result<RobloxAssetId, OpenCloudError>> {
	const sentAt = new Date();
	const created = await client.create(
		{ templatePlaceId: desired.templatePlaceId ?? DEFAULT_TEMPLATE_PLACE_ID, universeId },
		createRequestOptions(context),
	);
	if (created.success) {
		return { data: asRobloxAssetId(created.data.placeId), success: true };
	}

	return {
		err: isUnknownCreateOutcome(created.err)
			? new UnconfirmedPlaceCreateError(created.err, {
					key: desired.key,
					sentAt: sentAt.toISOString(),
				})
			: created.err,
		success: false,
	};
}
