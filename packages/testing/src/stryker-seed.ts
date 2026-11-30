import type { IncrementalReport } from "./stryker-incremental.ts";

/** A file read from a sibling worktree, with its modified time. */
export interface TimedContent {
	/** The file content. */
	readonly content: string;
	/** The modified time in milliseconds. */
	readonly modifiedAt: number;
}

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

/**
 * The support fingerprint to seed next to a sibling's report. A fingerprint
 * older than the report does not describe it: the sibling may be mid-run,
 * with a new report and the old fingerprint. Without a fingerprint that
 * describes the report, none is seeded, so the next run resets the report.
 *
 * @param reportModifiedAt - The sibling report's modified time, or
 *   `undefined` when it is gone.
 * @param support - The sibling's support file, or `undefined` when absent.
 * @returns The fingerprint file content to seed, or `undefined` for none.
 */
export function pickSeedFingerprint(
	reportModifiedAt: number | undefined,
	support: TimedContent | undefined,
): string | undefined {
	if (reportModifiedAt === undefined || support === undefined) {
		return undefined;
	}

	return support.modifiedAt < reportModifiedAt ? undefined : support.content;
}
