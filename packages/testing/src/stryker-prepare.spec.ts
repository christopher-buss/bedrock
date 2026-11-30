// cspell:ignore NOSYSTEM
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { describe, it, type TestContext, vi } from "vitest";

import {
	prepareIncrementalReportAsync,
	removeStrykerSandboxesAsync,
	seedIncrementalReportAsync,
} from "./stryker-prepare.ts";

function makeScratch(onTestFinished: TestContext["onTestFinished"]): string {
	const scratch = mkdtempSync(join(tmpdir(), "stryker-prepare-"));
	onTestFinished(() => {
		rmSync(scratch, { force: true, recursive: true });
	});
	return scratch;
}

/**
 * Runs git in a scratch repository with `GIT_*` dropped and empty global and
 * system config, so neither a hook nor a developer setup reaches it.
 *
 * @param root - Scratch directory that holds the empty global config.
 * @returns A git runner that throws on failure.
 */
function scratchGit(root: string): (cwd: string, args: ReadonlyArray<string>) => void {
	const globalConfig = join(root, "gitconfig");
	writeFileSync(globalConfig, "");
	const environment = {
		...Object.fromEntries(
			Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")),
		),
		GIT_CONFIG_GLOBAL: globalConfig,
		GIT_CONFIG_NOSYSTEM: "1",
	};
	return (cwd, args) => {
		const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
			cwd,
			encoding: "utf8",
			env: environment,
		});
		if (result.status !== 0) {
			throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
		}
	};
}

describe(removeStrykerSandboxesAsync, () => {
	it("should delete a leftover sandbox directory", async ({ expect, onTestFinished }) => {
		expect.assertions(2);

		const packageDirectory = makeScratch(onTestFinished);
		mkdirSync(join(packageDirectory, ".stryker-tmp", "sandbox-1"), { recursive: true });
		writeFileSync(join(packageDirectory, ".stryker-tmp", "sandbox-1", "a.spec.ts"), "");
		writeFileSync(join(packageDirectory, "keep.ts"), "");

		await removeStrykerSandboxesAsync(packageDirectory);

		expect(existsSync(join(packageDirectory, ".stryker-tmp"))).toBeFalse();
		expect(existsSync(join(packageDirectory, "keep.ts"))).toBeTrue();
	});

	it("should succeed when no sandbox directory exists", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		await expect(
			removeStrykerSandboxesAsync(makeScratch(onTestFinished)),
		).resolves.toBeUndefined();
	});
});

describe(prepareIncrementalReportAsync, () => {
	function writeReport(packageDirectory: string, content: string): string {
		const reportPath = join(packageDirectory, "reports", "stryker-incremental.json");
		mkdirSync(dirname(reportPath), { recursive: true });
		writeFileSync(reportPath, content);
		return reportPath;
	}

	it("should do nothing when the package has no report", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const packageDirectory = makeScratch(onTestFinished);

		await prepareIncrementalReportAsync(packageDirectory);

		expect(existsSync(join(packageDirectory, "reports"))).toBeFalse();
	});

	it("should set a report that does not parse aside as corrupt", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const packageDirectory = makeScratch(onTestFinished);
		const reportPath = writeReport(packageDirectory, "{ not json");

		await prepareIncrementalReportAsync(packageDirectory);

		expect(existsSync(reportPath)).toBeFalse();
		expect(readFileSync(`${reportPath}.corrupt`, "utf8")).toBe("{ not json");
	});

	it.for(["[]", "null", '{"files":null}', '{"files":1}', '{"files":{"src/a.ts":{}}}'])(
		"should set a report %s without mutated files aside as corrupt",
		async (content, { expect, onTestFinished }) => {
			expect.assertions(1);

			const packageDirectory = makeScratch(onTestFinished);
			const reportPath = writeReport(packageDirectory, content);

			await prepareIncrementalReportAsync(packageDirectory);

			expect(existsSync(`${reportPath}.corrupt`)).toBeTrue();
		},
	);

	it("should drop test files that drifted from the disk", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const packageDirectory = makeScratch(onTestFinished);
		mkdirSync(join(packageDirectory, "src"));
		writeFileSync(join(packageDirectory, "src", "kept.spec.ts"), "kept");
		writeFileSync(join(packageDirectory, "src", "drifted.spec.ts"), "new");
		const reportPath = writeReport(
			packageDirectory,
			JSON.stringify({
				files: {},
				testFiles: {
					"src/drifted.spec.ts": { source: "old", tests: [] },
					"src/gone.spec.ts": { source: "gone", tests: [] },
					"src/kept.spec.ts": { source: "kept", tests: [] },
				},
			}),
		);

		await prepareIncrementalReportAsync(packageDirectory);

		expect(JSON.parse(readFileSync(reportPath, "utf8"))).toStrictEqual({
			files: {},
			testFiles: { "src/kept.spec.ts": { source: "kept", tests: [] } },
		});
	});

	it("should leave no temporary file behind", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const packageDirectory = makeScratch(onTestFinished);
		writeReport(packageDirectory, JSON.stringify({ files: {} }));

		await prepareIncrementalReportAsync(packageDirectory);

		expect(readdirSync(join(packageDirectory, "reports"))).toStrictEqual([
			"stryker-incremental.json",
		]);
	});

	it("should fail when the report cannot be read", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const packageDirectory = makeScratch(onTestFinished);
		mkdirSync(join(packageDirectory, "reports", "stryker-incremental.json"), {
			recursive: true,
		});

		await expect(prepareIncrementalReportAsync(packageDirectory)).rejects.toThrow("EISDIR");
	});
});

describe(seedIncrementalReportAsync, () => {
	interface Layout {
		readonly packageDirectory: string;
		readonly root: string;
		siblingWith(name: string, files: Record<string, string>): string;
		readonly workspaceRoot: string;
	}

	function makeLayout(onTestFinished: TestContext["onTestFinished"]): Layout {
		const root = makeScratch(onTestFinished);
		const workspaceRoot = join(root, "local");
		const packageDirectory = join(workspaceRoot, "packages", "foo");
		mkdirSync(join(packageDirectory, "src"), { recursive: true });
		writeFileSync(join(packageDirectory, "src", "a.ts"), "source a");
		writeFileSync(join(packageDirectory, "src", "a.spec.ts"), "spec a");
		function siblingWith(name: string, files: Record<string, string>): string {
			const sibling = join(root, name);
			for (const [path, content] of Object.entries(files)) {
				const target = join(sibling, "packages", "foo", "reports", path);
				mkdirSync(dirname(target), { recursive: true });
				writeFileSync(target, content);
			}

			return sibling;
		}

		return { packageDirectory, root, siblingWith, workspaceRoot };
	}

	function reportMatching(count: number): string {
		const entries: Array<[string, string]> = [
			["src/a.ts", "source a"],
			["src/a.spec.ts", "spec a"],
		];
		return JSON.stringify({
			files: Object.fromEntries(
				entries.slice(0, count).map(([name, source]) => [name, { mutants: [], source }]),
			),
		});
	}

	it("should copy the sibling report that best matches the disk", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(3);

		const layout = makeLayout(onTestFinished);
		const weak = layout.siblingWith("weak", { "stryker-incremental.json": reportMatching(1) });
		const best = layout.siblingWith("best", {
			"stryker-incremental.json": reportMatching(2),
			"stryker-support.json": '{"fingerprint":"best"}',
		});
		const tie = layout.siblingWith("tie", { "stryker-incremental.json": reportMatching(2) });

		const seeded = await seedIncrementalReportAsync({
			listWorktrees: () => [layout.workspaceRoot, weak, best, tie],
			packageDirectory: layout.packageDirectory,
			workspaceRoot: layout.workspaceRoot,
		});

		const reports = join(layout.packageDirectory, "reports");

		expect(seeded).toBe(best);
		expect(readFileSync(join(reports, "stryker-incremental.json"), "utf8")).toBe(
			reportMatching(2),
		);
		expect(readFileSync(join(reports, "stryker-support.json"), "utf8")).toBe(
			'{"fingerprint":"best"}',
		);
	});

	it("should delete the local fingerprint when the sibling has none", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const layout = makeLayout(onTestFinished);
		const sibling = layout.siblingWith("sibling", {
			"stryker-incremental.json": reportMatching(1),
		});
		const local = join(layout.packageDirectory, "reports", "stryker-support.json");
		mkdirSync(dirname(local));
		writeFileSync(local, '{"fingerprint":"local"}');

		await seedIncrementalReportAsync({
			listWorktrees: () => [sibling],
			packageDirectory: layout.packageDirectory,
			workspaceRoot: layout.workspaceRoot,
		});

		expect(existsSync(local)).toBeFalse();
	});

	it("should seed no fingerprint older than the sibling report", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const layout = makeLayout(onTestFinished);
		const sibling = layout.siblingWith("sibling", {
			"stryker-incremental.json": reportMatching(1),
			"stryker-support.json": '{"fingerprint":"old"}',
		});
		const earlier = new Date(Date.now() - 60_000);
		utimesSync(
			join(sibling, "packages", "foo", "reports", "stryker-support.json"),
			earlier,
			earlier,
		);

		await seedIncrementalReportAsync({
			listWorktrees: () => [sibling],
			packageDirectory: layout.packageDirectory,
			workspaceRoot: layout.workspaceRoot,
		});

		expect(
			existsSync(join(layout.packageDirectory, "reports", "stryker-support.json")),
		).toBeFalse();
	});

	/**
	 * Gives the sibling report's modified time from a list, one entry per
	 * read, as if the sibling rewrote the report between reads.
	 *
	 * @param times - The modified time to give on each read.
	 * @returns A `modifiedAt` seam.
	 */
	function changingReport(
		times: ReadonlyArray<number>,
	): (path: string) => Promise<number | undefined> {
		const pending = [...times];
		return async (path) => {
			return path.endsWith("stryker-incremental.json") ? pending.shift() : undefined;
		};
	}

	it.for<[string, ReadonlyArray<number>]>([
		["while its content is read", [1, 2, 1]],
		["before its fingerprint is checked", [1, 1, 2]],
	])(
		"should seed nothing when the sibling report changes %s",
		async ([, times], { expect, onTestFinished }) => {
			expect.assertions(2);

			const layout = makeLayout(onTestFinished);
			const sibling = layout.siblingWith("sibling", {
				"stryker-incremental.json": reportMatching(1),
				"stryker-support.json": '{"fingerprint":"new"}',
			});

			const seeded = await seedIncrementalReportAsync({
				listWorktrees: () => [sibling],
				modifiedAt: changingReport(times),
				packageDirectory: layout.packageDirectory,
				workspaceRoot: layout.workspaceRoot,
			});

			expect(seeded).toBeUndefined();
			expect(existsSync(join(layout.packageDirectory, "reports"))).toBeFalse();
		},
	);

	it("should seed when the sibling report keeps its modified time", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(2);

		const layout = makeLayout(onTestFinished);
		const sibling = layout.siblingWith("sibling", {
			"stryker-incremental.json": reportMatching(1),
			"stryker-support.json": '{"fingerprint":"new"}',
		});

		const seeded = await seedIncrementalReportAsync({
			listWorktrees: () => [sibling],
			modifiedAt: changingReport([1, 1, 1]),
			packageDirectory: layout.packageDirectory,
			workspaceRoot: layout.workspaceRoot,
		});

		expect(seeded).toBe(sibling);
		expect(
			readFileSync(join(layout.packageDirectory, "reports", "stryker-support.json"), "utf8"),
		).toBe('{"fingerprint":"new"}');
	});

	it("should keep a local report", async ({ expect, onTestFinished }) => {
		expect.assertions(2);

		const layout = makeLayout(onTestFinished);
		const sibling = layout.siblingWith("sibling", {
			"stryker-incremental.json": reportMatching(2),
		});
		const local = join(layout.packageDirectory, "reports", "stryker-incremental.json");
		mkdirSync(dirname(local));
		writeFileSync(local, "local");

		const seeded = await seedIncrementalReportAsync({
			listWorktrees: () => [sibling],
			packageDirectory: layout.packageDirectory,
			workspaceRoot: layout.workspaceRoot,
		});

		expect(seeded).toBeUndefined();
		expect(readFileSync(local, "utf8")).toBe("local");
	});

	it("should seed nothing when no sibling report matches", async ({ expect, onTestFinished }) => {
		expect.assertions(2);

		const layout = makeLayout(onTestFinished);
		const unrelated = layout.siblingWith("unrelated", {
			"stryker-incremental.json": reportMatching(0),
		});
		const corrupt = layout.siblingWith("corrupt", { "stryker-incremental.json": "{ broken" });
		const empty = join(layout.root, "empty");

		const seeded = await seedIncrementalReportAsync({
			listWorktrees: () => [unrelated, corrupt, empty],
			packageDirectory: layout.packageDirectory,
			workspaceRoot: layout.workspaceRoot,
		});

		expect(seeded).toBeUndefined();
		expect(existsSync(join(layout.packageDirectory, "reports"))).toBeFalse();
	});

	it("should seed nothing outside a git repository", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const layout = makeLayout(onTestFinished);

		await expect(
			seedIncrementalReportAsync({
				packageDirectory: layout.packageDirectory,
				workspaceRoot: layout.workspaceRoot,
			}),
		).resolves.toBeUndefined();
	});

	it("should create the reports directory next to existing reports", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const layout = makeLayout(onTestFinished);
		mkdirSync(join(layout.packageDirectory, "reports", "mutation"), { recursive: true });
		const sibling = layout.siblingWith("sibling", {
			"stryker-incremental.json": reportMatching(1),
		});

		await expect(
			seedIncrementalReportAsync({
				listWorktrees: () => [sibling],
				packageDirectory: layout.packageDirectory,
				workspaceRoot: layout.workspaceRoot,
			}),
		).resolves.toBe(sibling);
	});

	it("should seed from a sibling git worktree", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const root = makeScratch(onTestFinished);
		const main = join(root, "main");
		const linked = join(root, "linked");
		const decoy = join(root, "decoy");
		const git = scratchGit(root);

		for (const repo of [main, decoy]) {
			mkdirSync(join(repo, "packages", "foo", "src"), { recursive: true });
			writeFileSync(join(repo, "packages", "foo", "src", "a.ts"), "source a");
			git(repo, ["init", "--quiet"]);
			git(repo, ["add", "."]);
			git(repo, ["commit", "--quiet", "-m", "init"]);
		}

		git(main, ["worktree", "add", "--quiet", linked]);
		const report = JSON.stringify({
			files: { "src/a.ts": { mutants: [], source: "source a" } },
		});
		mkdirSync(join(main, "packages", "foo", "reports"));
		writeFileSync(join(main, "packages", "foo", "reports", "stryker-incremental.json"), report);
		vi.stubEnv("GIT_DIR", join(decoy, ".git"));
		onTestFinished(() => {
			vi.unstubAllEnvs();
		});

		const seeded = await seedIncrementalReportAsync({
			packageDirectory: join(linked, "packages", "foo"),
			workspaceRoot: linked,
		});

		expect(seeded).toBe(realpathSync.native(main).replaceAll("\\", "/"));
	});
});
