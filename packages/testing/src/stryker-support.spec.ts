import { describe, it } from "vitest";

import { fingerprintSupportInputs, isSupportInput, supportForceReason } from "./stryker-support.ts";

describe(isSupportInput, () => {
	it.for([
		"tests/helpers/fake.ts",
		"tests/fixtures/place.luau",
		"src/__fixtures__/body.json",
		"vite.config.ts",
		"stryker.config.ts",
		"package.json",
		"tsconfig.build.json",
		"src/types.d.ts",
		"src/index.spec-d.ts",
	])("should treat %s as a support input", (path, { expect }) => {
		expect.assertions(1);

		expect(isSupportInput(path)).toBeTrue();
	});

	it.for(["src/index.ts", "src/core/diff.ts", "src/index.spec.ts", "tests/e2e/run.test.ts"])(
		"should leave %s to the mutate target or spec checks",
		(path, { expect }) => {
			expect.assertions(1);

			expect(isSupportInput(path)).toBeFalse();
		},
	);
});

describe(fingerprintSupportInputs, () => {
	it("should not depend on the order the inputs were found in", ({ expect }) => {
		expect.assertions(1);

		const a = { content: "a", path: "a.ts" };
		const b = { content: "b", path: "b.ts" };

		expect(fingerprintSupportInputs([a, b])).toBe(fingerprintSupportInputs([b, a]));
	});

	it("should change when a file content changes", ({ expect }) => {
		expect.assertions(1);

		expect(fingerprintSupportInputs([{ content: "a", path: "a.ts" }])).not.toBe(
			fingerprintSupportInputs([{ content: "b", path: "a.ts" }]),
		);
	});

	it("should change when a file moves", ({ expect }) => {
		expect.assertions(1);

		expect(fingerprintSupportInputs([{ content: "a", path: "a.ts" }])).not.toBe(
			fingerprintSupportInputs([{ content: "a", path: "b.ts" }]),
		);
	});

	it("should keep path and content apart", ({ expect }) => {
		expect.assertions(1);

		expect(fingerprintSupportInputs([{ content: "bc", path: "a" }])).not.toBe(
			fingerprintSupportInputs([{ content: "c", path: "ab" }]),
		);
	});

	it("should keep one file's content apart from the next file's path", ({ expect }) => {
		expect.assertions(1);

		const joined = [
			{ content: "bc", path: "a" },
			{ content: "e", path: "d" },
		];
		const split = [
			{ content: "b", path: "a" },
			{ content: "e", path: "cd" },
		];

		expect(fingerprintSupportInputs(joined)).not.toBe(fingerprintSupportInputs(split));
	});

	it("should give a known digest for no inputs", ({ expect }) => {
		expect.assertions(1);

		expect(fingerprintSupportInputs([])).toBe(
			"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
		);
	});
});

describe(supportForceReason, () => {
	it("should force when no fingerprint was stored", ({ expect }) => {
		expect.assertions(1);

		expect(supportForceReason(undefined, "abc")).toBe("no stored test-input fingerprint");
	});

	it("should force when the fingerprint differs", ({ expect }) => {
		expect.assertions(1);

		expect(supportForceReason("old", "new")).toBe("test inputs changed");
	});

	it("should not force when the fingerprint matches", ({ expect }) => {
		expect.assertions(1);

		expect(supportForceReason("same", "same")).toBeUndefined();
	});
});
