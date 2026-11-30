import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { writeFileAtomicAsync } from "./stryker-prepare.ts";
import {
	fingerprintSupportInputs,
	isSupportInput,
	supportForceReason,
	type SupportInput,
} from "./stryker-support.ts";

/** Whether to force a package, and how to remember a completed run. */
export interface SupportForcePlan {
	/** Extra Stryker CLI arguments: `--force` or nothing. */
	readonly args: ReadonlyArray<string>;
	/** Why the package is forced, or `undefined` when it is not. */
	readonly reason: string | undefined;
	/**
	 * Stores the current fingerprint, but only when Stryker rewrote the
	 * incremental report, so an aborted run forces again next time.
	 */
	recordAsync(): Promise<void>;
}

const SKIPPED_DIRECTORIES = new Set([
	".stryker-tmp",
	"coverage",
	"dist",
	"node_modules",
	"reports",
]);
const SHARED_SOURCES = ["packages/testing/src", "packages/vite-config/src"];
const ROOT_FILES = ["pnpm-lock.yaml"];
const SPEC_FILE = /\.(?:spec|spec-d|test)\.ts$/;
const SUPPORT_FILE = join("reports", "stryker-support.json");
const INCREMENTAL_FILE = join("reports", "stryker-incremental.json");

/**
 * Decides whether a package's run needs `--force` because a test input that
 * Stryker's incremental report cannot see changed: a helper, fixture, config,
 * the shared test setup, or the lockfile.
 *
 * @param options - The package to plan for.
 * @param options.packageDirectory - Package that holds the Stryker config.
 * @param options.workspaceRoot - The repository root.
 * @returns The plan; call `recordAsync` after Stryker exits.
 */
export async function planSupportForceAsync({
	packageDirectory,
	workspaceRoot,
}: {
	readonly packageDirectory: string;
	readonly workspaceRoot: string;
}): Promise<SupportForcePlan> {
	const fingerprint = fingerprintSupportInputs(
		await collectSupportInputsAsync(packageDirectory, workspaceRoot),
	);
	const stored = await readStoredFingerprintAsync(packageDirectory);
	const reason = supportForceReason(stored, fingerprint);
	const reportPath = join(packageDirectory, INCREMENTAL_FILE);
	const before = await modifiedAtAsync(reportPath);
	return {
		args: reason === undefined ? [] : ["--force"],
		reason,
		recordAsync: async () => {
			const after = await modifiedAtAsync(reportPath);
			if (after === undefined || after === before) {
				return;
			}

			await writeFileAtomicAsync(
				join(packageDirectory, SUPPORT_FILE),
				JSON.stringify({ fingerprint }),
			);
		},
	};
}

async function readOptionalAsync(path: string): Promise<string | undefined> {
	try {
		return await readFile(path, "utf8");
	} catch {
		return undefined;
	}
}

/**
 * Reads every file under a directory, skipping build output, dependencies,
 * reports and Stryker sandboxes. Symbolic links are not followed.
 *
 * @param directory - Directory to walk.
 * @param keep - Filter on the `/`-separated path relative to `directory`.
 * @returns The kept files, keyed by that relative path.
 */
async function readTreeAsync(
	directory: string,
	keep: (relativePath: string) => boolean,
): Promise<Array<SupportInput>> {
	const inputs: Array<SupportInput> = [];
	const pending = [""];
	for (let relative = pending.pop(); relative !== undefined; relative = pending.pop()) {
		const entries = await readdir(join(directory, relative), { withFileTypes: true });
		for (const entry of entries) {
			const path = `${relative}${entry.name}`;
			if (entry.isDirectory() && !SKIPPED_DIRECTORIES.has(entry.name)) {
				pending.push(`${path}/`);
			} else if (entry.isFile() && keep(path)) {
				inputs.push({
					content: await readFile(join(directory, path)),
					path,
				});
			}
		}
	}

	return inputs;
}

async function collectSupportInputsAsync(
	packageDirectory: string,
	workspaceRoot: string,
): Promise<Array<SupportInput>> {
	const inputs = await readTreeAsync(packageDirectory, isSupportInput);
	for (const source of SHARED_SOURCES) {
		const files = await readTreeAsync(join(workspaceRoot, source), (path) => {
			return !SPEC_FILE.test(path);
		});
		inputs.push(...files.map((file) => ({ ...file, path: `${source}/${file.path}` })));
	}

	for (const name of ROOT_FILES) {
		const content = await readOptionalAsync(join(workspaceRoot, name));
		if (content !== undefined) {
			inputs.push({ content, path: name });
		}
	}

	return inputs;
}

async function modifiedAtAsync(path: string): Promise<number | undefined> {
	try {
		const stats = await stat(path);
		return stats.mtimeMs;
	} catch {
		return undefined;
	}
}

async function readStoredFingerprintAsync(packageDirectory: string): Promise<string | undefined> {
	const content = await readOptionalAsync(join(packageDirectory, SUPPORT_FILE));
	try {
		const value = JSON.parse(String(content));
		if (typeof value !== "object" || !value || !("fingerprint" in value)) {
			return undefined;
		}

		const { fingerprint } = value;
		return typeof fingerprint === "string" ? fingerprint : undefined;
	} catch {
		return undefined;
	}
}
