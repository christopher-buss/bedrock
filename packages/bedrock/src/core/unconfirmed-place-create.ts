import { OpenCloudError } from "@bedrock-rbx/ocale";

import type { ResourceKey } from "../types/ids.ts";

/**
 * A place create that ended without a known result: Roblox may have made the
 * place all the same. Bedrock never retries it, and records the Key so no
 * later Deploy creates the place again until the user resolves it.
 */
export class UnconfirmedPlaceCreateError extends OpenCloudError {
	/** Key of the place the create was for. */
	public readonly key: ResourceKey;
	public override readonly name: string = "UnconfirmedPlaceCreateError";
	/** When the create was sent, as an ISO 8601 timestamp. */
	public readonly sentAt: string;

	/**
	 * Wraps the failure that ended the place create.
	 *
	 * @param cause - Why the create ended without a known result.
	 * @param create - Key of the place and when the create was sent.
	 */
	constructor(
		cause: OpenCloudError,
		{ key, sentAt }: { readonly key: ResourceKey; readonly sentAt: string },
	) {
		super(
			`the create of place '${key}' ended without a known result (${cause.message}), so Roblox may have made the place; nothing was retried. If the place exists, import it; if it does not, remove place.${key} from config or give it a new Key`,
			{ cause },
		);
		this.key = key;
		this.sentAt = sentAt;
	}
}
