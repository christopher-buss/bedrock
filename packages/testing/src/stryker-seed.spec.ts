import { describe, it } from "vitest";

import { parseWorktreeList, pickSeedFingerprint, scoreSeedReport } from "./stryker-seed.ts";

describe(parseWorktreeList, () => {
	it("should list every worktree path", ({ expect }) => {
		expect.assertions(1);

		const porcelain = [
			"worktree D:/repo",
			"HEAD 0123",
			"branch refs/heads/main",
			"",
			"worktree D:/worktrees/feature with space",
			"HEAD 4567",
			"detached",
			"",
		].join("\r\n");

		expect(parseWorktreeList(porcelain)).toStrictEqual([
			"D:/repo",
			"D:/worktrees/feature with space",
		]);
	});

	it("should list nothing for empty output", ({ expect }) => {
		expect.assertions(1);

		expect(parseWorktreeList("")).toStrictEqual([]);
	});

	it("should list nothing when git could not start", ({ expect }) => {
		expect.assertions(1);

		expect(parseWorktreeList(undefined)).toStrictEqual([]);
	});
});

describe(scoreSeedReport, () => {
	const disk: Record<string, string> = {
		"src/a.spec.ts": "spec a",
		"src/a.ts": "source a",
		"src/b.ts": "source b",
	};
	function readCurrent(relativePath: string): string | undefined {
		return disk[relativePath];
	}

	it("should count source and test files that match the disk", ({ expect }) => {
		expect.assertions(1);

		const score = scoreSeedReport(
			{
				files: {
					"src/a.ts": { mutants: [], source: "source a" },
					"src/b.ts": { mutants: [], source: "old b" },
					"src/gone.ts": { mutants: [], source: "gone" },
				},
				testFiles: {
					"src/a.spec.ts": { source: "spec a" },
					"src/b.spec.ts": { source: "spec b" },
				},
			},
			readCurrent,
		);

		expect(score).toBe(2);
	});

	it("should not count entries stored without source", ({ expect }) => {
		expect.assertions(1);

		expect(
			scoreSeedReport({ files: {}, testFiles: { "src/missing.spec.ts": {} } }, () => {}),
		).toBe(0);
	});

	it("should score a report without test files by its source files", ({ expect }) => {
		expect.assertions(1);

		expect(
			scoreSeedReport(
				{ files: { "src/a.ts": { mutants: [], source: "source a" } } },
				readCurrent,
			),
		).toBe(1);
	});
});

describe(pickSeedFingerprint, () => {
	it("should seed a fingerprint written after the report", ({ expect }) => {
		expect.assertions(1);

		expect(pickSeedFingerprint(1, { content: "f", modifiedAt: 2 })).toBe("f");
	});

	it("should seed a fingerprint written with the report", ({ expect }) => {
		expect.assertions(1);

		expect(pickSeedFingerprint(1, { content: "f", modifiedAt: 1 })).toBe("f");
	});

	it("should seed no fingerprint older than the report", ({ expect }) => {
		expect.assertions(1);

		expect(pickSeedFingerprint(2, { content: "f", modifiedAt: 1 })).toBeUndefined();
	});

	it("should seed no fingerprint when the sibling has none", ({ expect }) => {
		expect.assertions(1);

		expect(pickSeedFingerprint(1, undefined)).toBeUndefined();
	});

	it("should seed no fingerprint when the report is gone", ({ expect }) => {
		expect.assertions(1);

		expect(pickSeedFingerprint(undefined, { content: "f", modifiedAt: 1 })).toBeUndefined();
	});
});
