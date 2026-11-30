import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "vitest";

import { removeStrykerSandboxesAsync } from "./stryker-prepare.ts";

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
