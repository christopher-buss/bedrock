// Wire types for the `/universes/v1/universes/create` endpoint. Internal to
// the subpath; not re-exported.

/**
 * Wire shape of the create-universe success response body.
 */
export interface CreatedUniverseWire {
	/** ID of the root place Roblox created with the universe. */
	readonly rootPlaceId: number;
	/** ID Roblox assigned to the new universe. */
	readonly universeId: number;
}
