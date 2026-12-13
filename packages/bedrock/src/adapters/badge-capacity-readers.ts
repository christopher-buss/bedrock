import type { BadgesClient } from "@bedrock-rbx/ocale/badges";

import type { ResourceDriver } from "../ports/resource-driver.ts";
import type { RobloxAssetId } from "../types/ids.ts";
import { applyRequestOptions } from "./create-request-options.ts";

/**
 * Build the badge Driver methods that read the free badge quota and the
 * price of one create beyond it.
 *
 * @param deps - The badges client and the universe whose quota is read.
 * @returns The `readCreateCapacity` and `readCreatePrice` methods.
 */
export function capacityReaders(deps: {
	readonly client: Pick<BadgesClient, "getCreationPrice" | "getFreeQuota">;
	readonly universeId: RobloxAssetId;
}): Required<Pick<ResourceDriver<"badge">, "readCreateCapacity" | "readCreatePrice">> {
	return {
		readCreateCapacity: async (context) => {
			return deps.client.getFreeQuota(
				{ universeId: deps.universeId },
				applyRequestOptions(context),
			);
		},
		readCreatePrice: async (context) => {
			return deps.client.getCreationPrice(applyRequestOptions(context));
		},
	};
}
