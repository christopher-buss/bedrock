import { describe, it } from "vitest";

import {
	type IncrementalReport,
	parseIncrementalReport,
	type ReadPackageFile,
	sanitizeIncrementalReport,
} from "./stryker-incremental.ts";

function report(overrides: Partial<IncrementalReport> = {}): IncrementalReport {
	return {
		files: {
			"src/a.ts": {
				language: "typescript",
				mutants: [{ id: "1", status: "Killed", statusReason: "expected 1 to be 2" }],
				source: "export const a = 1;",
			},
		},
		schemaVersion: "2",
		testFiles: {
			"src/a.spec.ts": {
				source: "it('should a')",
				tests: [{ id: "0", name: "should a" }],
			},
		},
		thresholds: { high: 100, low: 100 },
		...overrides,
	};
}

function onDisk(files: Record<string, string>): ReadPackageFile {
	return (relativePath) => files[relativePath];
}

describe(sanitizeIncrementalReport, () => {
	it("should keep a test file whose content is unchanged", ({ expect }) => {
		expect.assertions(1);

		const input = report();

		expect(
			sanitizeIncrementalReport(input, onDisk({ "src/a.spec.ts": "it('should a')" })),
		).toStrictEqual(input);
	});

	it("should drop a test file whose content drifted", ({ expect }) => {
		expect.assertions(1);

		const result = sanitizeIncrementalReport(
			report(),
			onDisk({ "src/a.spec.ts": "it('should b')" }),
		);

		expect(result.testFiles).toStrictEqual({});
	});

	it("should drop a test file that no longer exists", ({ expect }) => {
		expect.assertions(1);

		const result = sanitizeIncrementalReport(report(), onDisk({}));

		expect(result.testFiles).toStrictEqual({});
	});

	it("should drop a test file stored without its source", ({ expect }) => {
		expect.assertions(1);

		const result = sanitizeIncrementalReport(
			report({ testFiles: { "src/gone.spec.ts": { tests: [] } } }),
			onDisk({}),
		);

		expect(result.testFiles).toStrictEqual({});
	});

	it("should keep a report without test files as it is", ({ expect }) => {
		expect.assertions(1);

		const input = { files: {}, schemaVersion: "2" };

		expect(sanitizeIncrementalReport(input, onDisk({}))).toStrictEqual(input);
	});

	it("should drop mutants that timed out so they are judged again", ({ expect }) => {
		expect.assertions(1);

		const result = sanitizeIncrementalReport(
			report({
				files: {
					"src/a.ts": {
						mutants: [
							{ id: "1", status: "Timeout" },
							{ id: "2", status: "Survived" },
						],
						source: "a",
					},
				},
			}),
			onDisk({ "src/a.spec.ts": "it('should a')" }),
		);

		expect(result.files).toStrictEqual({
			"src/a.ts": { mutants: [{ id: "2", status: "Survived" }], source: "a" },
		});
	});

	it("should drop mutants killed only by a test timeout", ({ expect }) => {
		expect.assertions(1);

		const result = sanitizeIncrementalReport(
			report({
				files: {
					"src/a.ts": {
						mutants: [
							{
								id: "1",
								status: "Killed",
								statusReason: "Test timed out in 5000ms.",
							},
							{
								id: "2",
								status: "Killed",
								statusReason: "Test timed out in 15000ms.\nmore",
							},
							{
								id: "3",
								status: "Killed",
								statusReason: "Hook timed out; Test timed out in 5000ms.",
							},
							{ id: "4", status: "Killed" },
							{
								id: "5",
								status: "CompileError",
								statusReason: "Test timed out in 5000ms.",
							},
						],
						source: "a",
					},
				},
			}),
			onDisk({ "src/a.spec.ts": "it('should a')" }),
		);

		expect(result.files).toStrictEqual({
			"src/a.ts": {
				mutants: [
					{
						id: "3",
						status: "Killed",
						statusReason: "Hook timed out; Test timed out in 5000ms.",
					},
					{ id: "4", status: "Killed" },
					{
						id: "5",
						status: "CompileError",
						statusReason: "Test timed out in 5000ms.",
					},
				],
				source: "a",
			},
		});
	});

	it("should drop kills by a test that ran code in a changed source file", ({ expect }) => {
		expect.assertions(1);

		const result = sanitizeIncrementalReport(
			report({
				files: {
					"src/a.ts": {
						mutants: [{ id: "1", coveredBy: ["1"], status: "Survived" }],
						source: "old a",
					},
					"src/b.ts": {
						mutants: [{ id: "2", killedBy: ["3"], status: "Killed" }],
						source: "old b",
					},
					"src/c.ts": {
						mutants: [
							{ id: "3", killedBy: ["1"], status: "Killed" },
							{ id: "4", killedBy: ["2", "3"], status: "Killed" },
							{ id: "5", killedBy: ["2"], status: "Killed" },
							{ id: "6", coveredBy: ["3"], status: "Survived" },
						],
						source: "c",
					},
				},
			}),
			onDisk({ "src/a.spec.ts": "it('should a')", "src/a.ts": "new a", "src/c.ts": "c" }),
		);

		expect(result.files).toStrictEqual({
			"src/a.ts": {
				mutants: [{ id: "1", coveredBy: ["1"], status: "Survived" }],
				source: "old a",
			},
			"src/b.ts": { mutants: [], source: "old b" },
			"src/c.ts": {
				mutants: [
					{ id: "5", killedBy: ["2"], status: "Killed" },
					{ id: "6", coveredBy: ["3"], status: "Survived" },
				],
				source: "c",
			},
		});
	});

	it("should keep kills when the covering source file is unchanged", ({ expect }) => {
		expect.assertions(1);

		const input = report({
			files: {
				"src/a.ts": {
					mutants: [{ id: "1", coveredBy: ["1"], killedBy: ["1"], status: "Killed" }],
					source: "a",
				},
			},
		});

		expect(
			sanitizeIncrementalReport(
				input,
				onDisk({ "src/a.spec.ts": "it('should a')", "src/a.ts": "a" }),
			),
		).toStrictEqual(input);
	});
});

describe(parseIncrementalReport, () => {
	it("should accept a well-formed report", ({ expect }) => {
		expect.assertions(1);

		const input = report({
			files: {
				"src/a.ts": { mutants: [{ coveredBy: ["0"], killedBy: ["0"], status: "Killed" }] },
			},
		});

		expect(parseIncrementalReport(JSON.stringify(input))).toStrictEqual(input);
	});

	it("should accept mutants without coverage or kills", ({ expect }) => {
		expect.assertions(1);

		const input = report();

		expect(parseIncrementalReport(JSON.stringify(input))).toStrictEqual(input);
	});

	it.for([
		'{"files":[]}',
		'{"files":{"src/a.ts":null}}',
		'{"files":{"src/a.ts":{}}}',
		'{"files":{"src/a.ts":{"mutants":{}}}}',
		'{"files":{"src/a.ts":{"mutants":[null]}}}',
		'{"files":{"src/a.ts":{"mutants":[1]}}}',
		'{"files":{"src/a.ts":{"mutants":[{"coveredBy":1}]}}}',
		'{"files":{"src/a.ts":{"mutants":[{"killedBy":"0"}]}}}',
		'{"files":{},"testFiles":null}',
		'{"files":{},"testFiles":1}',
		'{"files":{},"testFiles":{"src/a.spec.ts":null}}',
		'{"files":{},"testFiles":{"src/a.spec.ts":{},"src/b.spec.ts":1}}',
		'{"files":{},"testFiles":{"src/a.spec.ts":[]}}',
	])("should reject the malformed report %s", (content, { expect }) => {
		expect.assertions(1);

		expect(parseIncrementalReport(content)).toBeUndefined();
	});
});
