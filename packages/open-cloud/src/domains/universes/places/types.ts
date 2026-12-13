/**
 * Caller-supplied input for the `publish` and `save` methods on
 * `PlacesClient`. Both methods take the same parameter shape; which
 * version-type query string is used is decided by the method, not the
 * caller.
 *
 * @since 0.1.0
 */
export interface PublishParameters {
	/** Raw `.rbxl` or `.rbxlx` file bytes. Must be non-empty. */
	readonly body: Uint8Array<ArrayBuffer>;
	/**
	 * Whether `body` is the binary or XML place format. The transport
	 * sends `application/octet-stream` for `"rbxl"` and `application/xml`
	 * for `"rbxlx"`, and the builder rejects payloads whose magic bytes
	 * disagree with the declared format before any HTTP call.
	 */
	readonly format: "rbxl" | "rbxlx";
	/** Stringified ID of the place inside the universe. */
	readonly placeId: string;
	/** Stringified ID of the universe that owns the place. */
	readonly universeId: string;
}

/**
 * Successful response from publishing or saving a new place version.
 *
 * @since 0.1.0
 */
export interface PlaceVersion {
	/**
	 * Auto-incrementing version number assigned by Roblox. Always at least
	 * `1` for the first publish; increases by one for every subsequent
	 * publish or save against the same place.
	 */
	readonly versionNumber: number;
}

/**
 * Caller-supplied input for `PlacesClient.create`.
 *
 * @since unreleased
 */
export interface CreatePlaceParameters {
	/**
	 * When `true`, copy the template's latest saved version; otherwise copy
	 * its latest published version.
	 */
	readonly anyLatestVersion?: boolean;
	/**
	 * Stringified ID of the place to copy. The key owner must own it, or it
	 * must be public, such as Roblox's Baseplate (`95206881`). Roblox answers
	 * HTTP 400 when it is absent, which is how a caller can check a key's
	 * scope without creating a place.
	 */
	readonly templatePlaceId?: string;
	/** Stringified ID of the universe that receives the new place. */
	readonly universeId: string;
}

/**
 * Successful response from creating a place.
 *
 * @since unreleased
 */
export interface CreatedPlace {
	/** Stringified ID Roblox assigned to the new place. */
	readonly placeId: string;
}
