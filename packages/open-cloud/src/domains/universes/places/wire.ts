// Wire-level shapes for responses returned by the legacy
// `/universes/v1/.../versions` publish-version endpoint. Internal to
// the subpath; not re-exported.

/**
 * Wire shape of the publish-version success response body.
 */
export interface PlaceVersionWire {
	/** Auto-incrementing version number assigned by Roblox. */
	readonly versionNumber: number;
}

/**
 * Wire shape of the create-place success response body.
 */
export interface CreatedPlaceWire {
	/** ID Roblox assigned to the new place. */
	readonly placeId: number;
}
