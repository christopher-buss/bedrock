import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import process from "node:process";

import {
	type IncrementalReport,
	parseIncrementalReport,
	type ReadPackageFile,
	sanitizeIncrementalReport,
} from "./stryker-incremental.ts";
import {
	parseWorktreeList,
	pickSeedFingerprint,
	scoreSeedReport,
	type TimedContent,
} from "./stryker-seed.ts";

/** A package's Stryker incremental report, relative to the package. */
export const INCREMENTAL_REPORT = join("reports", "stryker-incremental.json");
/** A package's stored test-input fingerprint, relative to the package. */
export const SUPPORT_FILE = join("reports", "stryker-support.json");

interface SiblingReport {
	readonly content: string;
	readonly modifiedAt: number | undefined;
	readonly root: string;
	readonly score: number;
}

/**
 * Reads a text file, treating any failure as absence.
 *
 * @param path - File to read.
 * @returns Its content, or `undefined` when it cannot be read.
 */
export async function readOptionalAsync(path: string): Promise<string | undefined> {
	try {
		return await readFile(path, "utf8");
	} catch {
		return undefined;
	}
}

/**
 * Reads a file's modified time, treating any failure as absence.
 *
 * @param path - File to inspect.
 * @returns The modified time in milliseconds, or `undefined`.
 */
export async function modifiedAtAsync(path: string): Promise<number | undefined> {
	try {
		const stats = await stat(path);
		return stats.mtimeMs;
	} catch {
		return undefined;
	}
}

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

	const report = parseIncrementalReport(content);
	if (report === undefined) {
		await rename(reportPath, `${reportPath}.corrupt`);
		return;
	}

	const sanitized = sanitizeIncrementalReport(report, packageFileReader(packageDirectory));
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

/**
 * Gives a package without an incremental report a copy of the closest
 * sibling worktree's report, so a new worktree does not start cold. Each
 * sibling report is scored by how many of its files match the local disk;
 * the first best one with a score above zero wins. Its support fingerprint
 * comes along only when it is at least as new as the report; otherwise the
 * local fingerprint is deleted so the next run resets the report. A sibling
 * report that changes while it is read is skipped, and one that changes
 * before its fingerprint is read seeds nothing. Siblings are only read.
 * Without `git` or a repository, nothing is seeded.
 *
 * @param options - The package to seed.
 * @param options.listWorktrees - Lists every worktree root; defaults to
 *   `git worktree list`.
 * @param options.modifiedAt - Reads a sibling report's modified time;
 *   defaults to `modifiedAtAsync`.
 * @param options.packageDirectory - Package that holds the Stryker config.
 * @param options.workspaceRoot - The repository root of this worktree.
 * @returns The sibling root the report came from, or `undefined`.
 */
export async function seedIncrementalReportAsync({
	listWorktrees = listGitWorktrees,
	modifiedAt = modifiedAtAsync,
	packageDirectory,
	workspaceRoot,
}: {
	readonly listWorktrees?: (workspaceRoot: string) => ReadonlyArray<string>;
	readonly modifiedAt?: (path: string) => Promise<number | undefined>;
	readonly packageDirectory: string;
	readonly workspaceRoot: string;
}): Promise<string | undefined> {
	const target = join(packageDirectory, INCREMENTAL_REPORT);
	if (existsSync(target)) {
		return undefined;
	}

	const packagePath = relative(workspaceRoot, packageDirectory);
	const best = await findBestSiblingAsync({
		modifiedAt,
		packagePath,
		readCurrent: packageFileReader(packageDirectory),
		roots: listWorktrees(workspaceRoot),
	});
	if (best === undefined) {
		return undefined;
	}

	const siblingPackage = join(best.root, packagePath);
	const support = await readTimedAsync(join(siblingPackage, SUPPORT_FILE));
	if ((await modifiedAt(join(siblingPackage, INCREMENTAL_REPORT))) !== best.modifiedAt) {
		return undefined;
	}

	const fingerprint = pickSeedFingerprint(best.modifiedAt, support);
	await mkdir(dirname(target), { recursive: true });
	await writeFileAtomicAsync(target, best.content);
	const localSupport = join(packageDirectory, SUPPORT_FILE);
	await (fingerprint === undefined
		? rm(localSupport, { force: true })
		: writeFileAtomicAsync(localSupport, fingerprint));

	return best.root;
}

function packageFileReader(packageDirectory: string): ReadPackageFile {
	return (relativePath) => {
		const path = join(packageDirectory, relativePath);
		return existsSync(path) ? readFileSync(path, "utf8") : undefined;
	};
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

async function readTimedAsync(path: string): Promise<TimedContent | undefined> {
	const content = await readOptionalAsync(path);
	if (content === undefined) {
		return undefined;
	}

	const stats = await stat(path);
	return { content, modifiedAt: stats.mtimeMs };
}

async function readSiblingReportAsync(
	path: string,
	modifiedAt: (path: string) => Promise<number | undefined>,
): Promise<
	| undefined
	| {
			readonly content: string;
			readonly modifiedAt: number | undefined;
			readonly report: IncrementalReport;
	  }
> {
	const before = await modifiedAt(path);
	const content = await readOptionalAsync(path);
	if ((await modifiedAt(path)) !== before) {
		return undefined;
	}

	const report = parseIncrementalReport(String(content));
	return report === undefined
		? undefined
		: { content: String(content), modifiedAt: before, report };
}

/**
 * Picks the sibling report that best matches the local disk.
 *
 * @param options - Where to look.
 * @param options.modifiedAt - Reads a report's modified time.
 * @param options.packagePath - The package, relative to a worktree root.
 * @param options.readCurrent - Reads a package-relative local file.
 * @param options.roots - Worktree roots to try.
 * @returns The first highest-scoring report, or `undefined` when none
 *   scores above zero.
 */
async function findBestSiblingAsync({
	modifiedAt,
	packagePath,
	readCurrent,
	roots,
}: {
	readonly modifiedAt: (path: string) => Promise<number | undefined>;
	readonly packagePath: string;
	readonly readCurrent: ReadPackageFile;
	readonly roots: ReadonlyArray<string>;
}): Promise<SiblingReport | undefined> {
	let best: SiblingReport | undefined;
	for (const root of roots) {
		const sibling = await readSiblingReportAsync(
			join(root, packagePath, INCREMENTAL_REPORT),
			modifiedAt,
		);
		if (sibling === undefined) {
			continue;
		}

		const score = scoreSeedReport(sibling.report, readCurrent);
		if (score > (best?.score ?? 0)) {
			best = { content: sibling.content, modifiedAt: sibling.modifiedAt, root, score };
		}
	}

	return best;
}

function listGitWorktrees(workspaceRoot: string): Array<string> {
	// A hook exports these; they would point git at another repository.
	const {
		GIT_COMMON_DIR: _commonDirectory,
		GIT_DIR: _gitDirectory,
		GIT_INDEX_FILE: _indexFile,
		GIT_WORK_TREE: _workTree,
		...environment
	} = process.env;
	const result = spawnSync("git", ["worktree", "list", "--porcelain"], {
		cwd: workspaceRoot,
		encoding: "utf8",
		env: environment,
	});
	return parseWorktreeList(result.stdout);
}
