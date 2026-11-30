import type { IncrementalReport } from "./stryker-incremental.ts";

const LINE_BREAK = /\r?\n/;
const WORKTREE_PREFIX = "worktree ";

/**
 * Reads the worktree paths from `git worktree list --porcelain` output.
 *
 * @param porcelain - The command's standard output; absent when git could
 *   not start.
 * @returns Every listed worktree path, the current one included.
 */
export function parseWorktreeList(porcelain: string | undefined): Array<string> {
	// Node reports a failed spawn's output as null, Bun as undefined.
	return String(porcelain)
		.split(LINE_BREAK)
		.filter((line) => line.startsWith(WORKTREE_PREFIX))
		.map((line) => line.slice(WORKTREE_PREFIX.length));
}

/**
 * How well a sibling worktree's incremental report fits the local disk: the
 * count of its source and test files whose stored content matches the local
 * file exactly. A report from an unrelated branch scores near zero.
 *
 * @param report - A sibling's parsed incremental report.
 * @param readCurrent - Reads a package-relative local file, or `undefined`
 *   when it does not exist.
 * @returns The number of matching files.
 */
export function scoreSeedReport(
	report: IncrementalReport,
	readCurrent: (relativePath: string) => string | undefined,
): number {
	const entries = [...Object.entries(report.files), ...Object.entries(report.testFiles ?? {})];
	return entries.filter(([name, file]) => {
		return typeof file.source === "string" && readCurrent(name) === file.source;
	}).length;
}
