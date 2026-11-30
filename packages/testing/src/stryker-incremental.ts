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

/**
 * Reads a package-relative file.
 *
 * @param relativePath - Path relative to the package, with `/` separators.
 * @returns The content, or `undefined` when the file does not exist.
 */
export type ReadPackageFile = (relativePath: string) => string | undefined;

/** A mutant as the Stryker incremental report stores it. */
interface IncrementalMutant {
	/** Ids of the tests that ran the mutant's code. */
	readonly coveredBy?: ReadonlyArray<string>;
	/** Ids of the tests that killed the mutant. */
	readonly killedBy?: ReadonlyArray<string>;
	readonly [key: string]: unknown;
	/** Final status, for example `Killed`, `Survived` or `Timeout`. */
	readonly status: string;
	/** Why the mutant got its status, such as the failed assertion. */
	readonly statusReason?: string;
}

/** A mutated source file in the Stryker incremental report. */
interface IncrementalFile {
	/** The results stored for the file's mutants. */
	readonly mutants: ReadonlyArray<IncrementalMutant>;
	readonly [key: string]: unknown;
	/** The file content when the report was written. */
	readonly source?: string;
}

/** A test file in the Stryker incremental report. */
interface IncrementalTestFile {
	readonly [key: string]: unknown;
	/** The file content when the report was written. */
	readonly source?: string;
}

const TEST_TIMEOUT_REASON = /^Test timed out in \d+ms/;

/**
 * Parses an incremental report, rejecting content that is not JSON or lacks a
 * field that the sanitizer reads: every file needs a `mutants` array of
 * objects, and `testFiles`, when present, must map names to objects.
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
 * A killed mutant is also dropped when a test that killed it ran code in a
 * source file that changed or is gone: the change can mask the kill. A test
 * that never ran code in the changed file cannot be affected through it, so
 * its kills stay. Test ids are only unique within one report, so they are
 * read from this report alone, before any test file is dropped.
 *
 * @param report - The parsed incremental report.
 * @param readCurrent - Reads a package-relative file, or `undefined` when it
 *   does not exist.
 * @returns A new report; the input is not changed.
 */
export function sanitizeIncrementalReport(
	report: IncrementalReport,
	readCurrent: ReadPackageFile,
): IncrementalReport {
	const suspect = testsInChangedSources(report, readCurrent);
	const files = Object.fromEntries(
		Object.entries(report.files).map(([name, file]) => {
			const mutants = file.mutants.filter((mutant) => {
				return !isLoadInduced(mutant) && !isKilledBySuspect(mutant, suspect);
			});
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

function isRecord(value: JSONValue | undefined): value is Record<string, JSONValue> {
	return typeof value === "object" && !!value && !Array.isArray(value);
}

function isOptionalArray(value: JSONValue | undefined): boolean {
	return value === undefined || Array.isArray(value);
}

function isIncrementalFile(value: JSONValue): boolean {
	if (!isRecord(value) || !Array.isArray(value["mutants"])) {
		return false;
	}

	return value["mutants"].every((mutant) => {
		return (
			isRecord(mutant) &&
			isOptionalArray(mutant["coveredBy"]) &&
			isOptionalArray(mutant["killedBy"])
		);
	});
}

function isIncrementalReport(value: JSONValue): value is IncrementalReport & JSONValue {
	if (!isRecord(value)) {
		return false;
	}

	const { files, testFiles } = value;
	if (!isRecord(files) || !Object.values(files).every(isIncrementalFile)) {
		return false;
	}

	return (
		testFiles === undefined || (isRecord(testFiles) && Object.values(testFiles).every(isRecord))
	);
}

function addAll(target: Set<string>, ids: ReadonlyArray<string> | undefined): void {
	if (ids === undefined) {
		return;
	}

	for (const id of ids) {
		target.add(id);
	}
}

/**
 * Collects the ids of every test that ran code in a source file whose stored
 * content no longer matches the disk.
 *
 * @param report - The parsed incremental report.
 * @param readCurrent - Reads a package-relative file.
 * @returns The test ids, as this report numbers them.
 */
function testsInChangedSources(
	report: IncrementalReport,
	readCurrent: ReadPackageFile,
): Set<string> {
	const ids = new Set<string>();
	for (const [name, file] of Object.entries(report.files)) {
		if (readCurrent(name) === file.source) {
			continue;
		}

		for (const mutant of file.mutants) {
			addAll(ids, mutant.coveredBy);
			addAll(ids, mutant.killedBy);
		}
	}

	return ids;
}

function isKilledBySuspect(mutant: IncrementalMutant, suspect: ReadonlySet<string>): boolean {
	return mutant.killedBy?.some((id) => suspect.has(id)) === true;
}

function isLoadInduced(mutant: IncrementalMutant): boolean {
	if (mutant.status === "Timeout") {
		return true;
	}

	return mutant.status === "Killed" && TEST_TIMEOUT_REASON.test(String(mutant.statusReason));
}
