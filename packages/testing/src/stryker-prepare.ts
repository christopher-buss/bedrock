import { rm } from "node:fs/promises";
import { join } from "node:path";

/**
 * Deletes the Stryker temp directory a crashed run left in a package, so its
 * sandbox copies cannot leak into the next run.
 *
 * @param packageDirectory - Package that holds the Stryker config.
 */
export async function removeStrykerSandboxesAsync(packageDirectory: string): Promise<void> {
	await rm(join(packageDirectory, ".stryker-tmp"), { force: true, recursive: true });
}
