import { createHash } from "node:crypto";

/** One file that feeds a package's tests, keyed by a stable path. */
export interface SupportInput {
	/** The file content, as text or raw bytes. */
	readonly content: string | Uint8Array;
	/** Where the file lives, with `/` separators. */
	readonly path: string;
}

const collator = new Intl.Collator("en");
const RUNTIME_SPEC = /\.(?:spec|test)\.ts$/;
const NOT_MUTATED = /\.(?:spec|spec-d|test|d)\.ts$/;

/**
 * Hashes every support input into one digest. Order does not matter; a
 * change to any path or content changes the digest.
 *
 * @param inputs - The support inputs found on disk.
 * @returns A hex SHA-256 digest.
 */
export function fingerprintSupportInputs(inputs: ReadonlyArray<SupportInput>): string {
	const hash = createHash("sha256");
	const sorted = inputs.toSorted((a, b) => collator.compare(a.path, b.path));
	for (const { content, path } of sorted) {
		hash.update(`${path}\0`);
		hash.update(content);
		hash.update("\0");
	}

	return hash.digest("hex");
}

/**
 * Whether a package file is a test input that Stryker's incremental report
 * cannot see: neither a mutate target nor a runtime spec. Helpers, fixtures
 * and configs fall here.
 *
 * @param relativePath - Package-relative path with `/` separators.
 * @returns `true` when a change to the file must force the package.
 */
export function isSupportInput(relativePath: string): boolean {
	if (RUNTIME_SPEC.test(relativePath)) {
		return false;
	}

	return (
		!relativePath.startsWith("src/") ||
		!relativePath.endsWith(".ts") ||
		NOT_MUTATED.test(relativePath)
	);
}

/**
 * Why a package's incremental report must be reset, judged from its support
 * fingerprint.
 *
 * @param stored - The fingerprint of the last completed run, if any.
 * @param current - The fingerprint of the files on disk now.
 * @returns The reason to reset, or `undefined` to reuse the report.
 */
export function supportForceReason(
	stored: string | undefined,
	current: string,
): string | undefined {
	if (stored === undefined) {
		return "no stored test-input fingerprint";
	}

	return stored === current ? undefined : "test inputs changed";
}
