/** A mutant as the Stryker incremental report stores it. */
export interface IncrementalMutant {
	readonly [key: string]: unknown;
	/** Final status, for example `Killed`, `Survived` or `Timeout`. */
	readonly status: string;
	/** Why the mutant got its status, such as the failed assertion. */
	readonly statusReason?: string;
}

/** A mutated source file in the Stryker incremental report. */
export interface IncrementalFile {
	/** The results stored for the file's mutants. */
	readonly mutants: ReadonlyArray<IncrementalMutant>;
	readonly [key: string]: unknown;
}

/** A test file in the Stryker incremental report. */
export interface IncrementalTestFile {
	readonly [key: string]: unknown;
	/** The file content when the report was written. */
	readonly source?: string;
}

/**
 * The parts of `reports/stryker-incremental.json` this module reads. Keys are
 * package-relative paths; every other field passes through unchanged.
 */
export interface IncrementalReport {
	/** Mutated source files by package-relative path. */
	readonly files: Readonly<Record<string, IncrementalFile>>;
	readonly [key: string]: unknown;
	/** Test files by package-relative path. */
	readonly testFiles?: Readonly<Record<string, IncrementalTestFile>>;
}

const TEST_TIMEOUT_REASON = /^Test timed out in \d+ms/;

/**
 * Parses an incremental report, rejecting content that is not JSON or has no
 * `files` object.
 *
 * @param content - The report file content.
 * @returns The report, or `undefined` when the content is not one.
 */
export function parseIncrementalReport(content: string): IncrementalReport | undefined {
	try {
		const value = JSON.parse(content);
		return isIncrementalReport(value) ? value : undefined;
	} catch {
		return undefined;
	}
}

/**
 * Removes the parts of an incremental report Stryker would wrongly reuse.
 *
 * Stryker only compares test bodies, so an edit to a spec's helpers, hooks or
 * imports keeps stale results. A test file whose content changed or that is
 * gone is dropped, which makes Stryker run every mutant it covers again.
 * Mutants that timed out, or were killed by a test timeout, are dropped too:
 * that result depends on machine load, not on the mutant.
 *
 * @param report - The parsed incremental report.
 * @param readCurrent - Reads a package-relative file, or `undefined` when it
 *   does not exist.
 * @returns A new report; the input is not changed.
 */
export function sanitizeIncrementalReport(
	report: IncrementalReport,
	readCurrent: (relativePath: string) => string | undefined,
): IncrementalReport {
	const files = Object.fromEntries(
		Object.entries(report.files).map(([name, file]) => {
			const mutants = file.mutants.filter((mutant) => !isLoadInduced(mutant));
			return [name, { ...file, mutants }];
		}),
	);
	if (report.testFiles === undefined) {
		return { ...report, files };
	}

	const testFiles = Object.fromEntries(
		Object.entries(report.testFiles).filter(([name, testFile]) => {
			return testFile.source !== undefined && readCurrent(name) === testFile.source;
		}),
	);
	return { ...report, files, testFiles };
}

function isIncrementalReport(value: JSONValue): value is IncrementalReport & JSONValue {
	if (typeof value !== "object" || !value || !("files" in value)) {
		return false;
	}

	return typeof value["files"] === "object" && !!value["files"];
}

function isLoadInduced(mutant: IncrementalMutant): boolean {
	if (mutant.status === "Timeout") {
		return true;
	}

	return mutant.status === "Killed" && TEST_TIMEOUT_REASON.test(String(mutant.statusReason));
}
