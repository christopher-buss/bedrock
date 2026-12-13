import type { OpenCloudError, Result } from "@bedrock-rbx/ocale";
import type { UniversesClient } from "@bedrock-rbx/ocale/universes";

import type {
	ProvisionedUniverse,
	ResourceApplyContext,
	ResourceDriver,
	UniverseCreateInput,
} from "../ports/resource-driver.ts";
import { asRobloxAssetId } from "../types/ids.ts";
import { applyRequestOptions, createRequestOptions } from "./create-request-options.ts";

/**
 * Build the universe Driver methods that create a universe, and that check
 * the API key may create one: a create with no template, which Roblox
 * rejects without creating anything.
 *
 * @param universes - The client that sends the create request.
 * @returns The `createUniverse` and `probeCreate` methods of the universe
 *   Driver.
 */
export function universeCreator(
	universes: Pick<UniversesClient, "create">,
): Pick<ResourceDriver<"universe">, "createUniverse" | "probeCreate"> {
	async function createUniverseAsync(
		input: UniverseCreateInput,
		context?: ResourceApplyContext,
	): Promise<Result<ProvisionedUniverse, OpenCloudError>> {
		const created = await universes.create(input, createRequestOptions(context));
		if (!created.success) {
			return created;
		}

		const { rootPlaceId, universeId } = created.data;
		return {
			data: {
				rootPlaceId: asRobloxAssetId(rootPlaceId),
				universeId: asRobloxAssetId(universeId),
			},
			success: true,
		};
	}

	return {
		createUniverse: createUniverseAsync,
		probeCreate: async (context) => universes.create({}, applyRequestOptions(context)),
	};
}
