/**
 * Caller-supplied input for `UniversesClient.create`.
 *
 * @since unreleased
 */
export interface CreateUniverseParameters {
	/**
	 * Stringified ID of the group that owns the new universe. When absent,
	 * the API key owner owns it.
	 */
	readonly groupId?: string;
	/**
	 * When `true`, publish the copied template as the root place's first
	 * version. Roblox's default applies when absent.
	 */
	readonly isPublish?: boolean;
	/**
	 * Stringified ID of the place to copy into the new root place, such as
	 * Roblox's Baseplate (`95206881`). Unlike the place create, this route
	 * rejects a place the key owner owns, root place or not, with HTTP 400
	 * "Invalid template place.". Roblox also answers HTTP 400 when it is
	 * absent, which is how a caller can check a key's scope without creating
	 * a universe.
	 */
	readonly templatePlaceId?: string;
}

/**
 * Successful response from creating a universe.
 *
 * @since unreleased
 */
export interface CreatedUniverse {
	/** Stringified ID of the root place Roblox created with the universe. */
	readonly rootPlaceId: string;
	/** Stringified ID Roblox assigned to the new universe. */
	readonly universeId: string;
}
