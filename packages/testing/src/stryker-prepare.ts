import { existsSync, readFileSync } from "node:fs";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";

import { type IncrementalReport, sanitizeIncrementalReport } from "./stryker-incremental.ts";

const INCREMENTAL_REPORT = join("reports", "stryker-incremental.json");

/**
 * Writes a file so a reader never sees it half written: the content goes to a
 * temporary sibling first, which then replaces the target.
 *
 * @param path - File to replace.
 * @param content - Its new content.
 */
export async function writeFileAtomicAsync(path: string, content: string): Promise<void> {
	const temporary = `${path}.${String(process.pid)}.tmp`;
	await writeFile(temporary, content);
	await rename(temporary, path);
}

/**
 * Makes a package's incremental report safe to reuse before Stryker reads it.
 * A missing report is left missing. A report that does not parse is renamed
 * to `stryker-incremental.json.corrupt` so the run starts cold. Otherwise
 * drifted test files and load-induced results are removed, see
 * `sanitizeIncrementalReport`.
 *
 * @param packageDirectory - Package that holds the Stryker config.
 */
export async function prepareIncrementalReportAsync(packageDirectory: string): Promise<void> {
	const reportPath = join(packageDirectory, INCREMENTAL_REPORT);
	const content = await readIfPresentAsync(reportPath);
	if (content === undefined) {
		return;
	}

	const report = parseReport(content);
	if (report === undefined) {
		await rename(reportPath, `${reportPath}.corrupt`);
		return;
	}

	const sanitized = sanitizeIncrementalReport(report, (relativePath) => {
		const path = join(packageDirectory, relativePath);
		return existsSync(path) ? readFileSync(path, "utf8") : undefined;
	});
	await writeFileAtomicAsync(reportPath, JSON.stringify(sanitized, undefined, 2));
}

/**
 * Deletes the Stryker temp directory a crashed run left in a package, so its
 * sandbox copies cannot leak into the next run.
 *
 * @param packageDirectory - Package that holds the Stryker config.
 */
export async function removeStrykerSandboxesAsync(packageDirectory: string): Promise<void> {
	await rm(join(packageDirectory, ".stryker-tmp"), { force: true, recursive: true });
}

function isIncrementalReport(value: JSONValue): value is IncrementalReport & JSONValue {
	if (typeof value !== "object" || !value || !("files" in value)) {
		return false;
	}

	return typeof value["files"] === "object" && !!value["files"];
}

function parseReport(content: string): IncrementalReport | undefined {
	try {
		const value = JSON.parse(content);
		return isIncrementalReport(value) ? value : undefined;
	} catch {
		return undefined;
	}
}

function isMissingFileError(err: unknown): boolean {
	return err instanceof Error && "code" in err && err.code === "ENOENT";
}

async function readIfPresentAsync(path: string): Promise<string | undefined> {
	try {
		return await readFile(path, "utf8");
	} catch (err) {
		if (isMissingFileError(err)) {
			return undefined;
		}

		throw err;
	}
}
