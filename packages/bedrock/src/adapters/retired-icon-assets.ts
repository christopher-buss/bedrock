import { OpenCloudError, type Result } from "@bedrock-rbx/ocale";
import type { AssetsClient } from "@bedrock-rbx/ocale/assets";

/**
 * The assets client a retirement uses to remove the icon of a provisioned
 * place or universe.
 *
 * @param icon - The Driver's icon dependencies, when it has them.
 * @param target - Names the Driver and the retired item, for the error.
 * @returns The assets client, or why the Driver cannot remove the icon.
 */
export function retiredIconAssets(
	icon: undefined | { readonly assets: AssetsClient },
	target: { readonly driver: string; readonly item: string },
): Result<AssetsClient, OpenCloudError> {
	return icon === undefined
		? {
				err: new OpenCloudError(
					`${target.driver} driver needs an assets client to remove the icon of ${target.item}`,
				),
				success: false,
			}
		: { data: icon.assets, success: true };
}
