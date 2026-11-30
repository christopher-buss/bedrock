import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it, type TestContext } from "vitest";

import { prepareIncrementalReportAsync, removeStrykerSandboxesAsync } from "./stryker-prepare.ts";

function makeScratch(onTestFinished: TestContext["onTestFinished"]): string {
	const scratch = mkdtempSync(join(tmpdir(), "stryker-prepare-"));
	onTestFinished(() => {
		rmSync(scratch, { force: true, recursive: true });
	});
	return scratch;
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

	it.for(["[]", "null", '{"files":null}', '{"files":1}'])(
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
