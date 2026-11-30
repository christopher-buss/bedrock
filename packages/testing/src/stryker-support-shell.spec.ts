import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	renameSync,
	rmSync,
	statSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it, type TestContext } from "vitest";

import { planSupportForceAsync } from "./stryker-support-shell.ts";

const PAST = new Date("2000-01-01T00:00:00Z");

interface Workspace {
	readonly packageDirectory: string;
	readonly workspaceRoot: string;
	write(path: string, content: string): void;
}

function makeWorkspace(onTestFinished: TestContext["onTestFinished"]): Workspace {
	const workspaceRoot = mkdtempSync(join(tmpdir(), "stryker-support-"));
	onTestFinished(() => {
		rmSync(workspaceRoot, { force: true, recursive: true });
	});
	function write(path: string, content: string): void {
		const target = join(workspaceRoot, path);
		mkdirSync(dirname(target), { recursive: true });
		writeFileSync(target, content);
	}

	write("pnpm-lock.yaml", "lock");
	write("packages/testing/src/stryker.ts", "shared");
	write("packages/vite-config/src/index.ts", "vite");
	write("packages/foo/src/index.ts", "source");
	write("packages/foo/src/index.spec.ts", "spec");
	write("packages/foo/tests/helpers/fake.ts", "helper");
	write("packages/foo/reports/stryker-incremental.json", "{}");
	return { packageDirectory: join(workspaceRoot, "packages/foo"), workspaceRoot, write };
}

/**
 * Plans, writes the report with a later modified time as a Stryker run does,
 * then records: one completed run.
 *
 * @param workspace - The workspace to run in.
 */
async function completeRunAsync(workspace: Workspace): Promise<void> {
	const plan = await planSupportForceAsync(workspace);
	workspace.write("packages/foo/reports/stryker-incremental.json", "{}");
	const later = new Date(Date.now() + 60_000);
	utimesSync(join(workspace.packageDirectory, "reports/stryker-incremental.json"), later, later);
	await plan.recordAsync();
}

describe(planSupportForceAsync, () => {
	it("should force a package that has no stored fingerprint", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const plan = await planSupportForceAsync(makeWorkspace(onTestFinished));

		expect(plan.reason).toBe("no stored test-input fingerprint");
	});

	it("should not force after a completed run with no changes", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		await completeRunAsync(workspace);

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: undefined,
		});
	});

	it("should force again when the run did not rewrite the report", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		const plan = await planSupportForceAsync(workspace);
		await plan.recordAsync();

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: "no stored test-input fingerprint",
		});
	});

	it("should not record when the run left no report", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		rmSync(join(workspace.packageDirectory, "reports"), { recursive: true });
		const plan = await planSupportForceAsync(workspace);
		await plan.recordAsync();

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: "no stored test-input fingerprint",
		});
	});

	it("should record when the run wrote the first report", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		rmSync(join(workspace.packageDirectory, "reports"), { recursive: true });
		const plan = await planSupportForceAsync(workspace);
		workspace.write("packages/foo/reports/stryker-incremental.json", "{}");
		await plan.recordAsync();

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: undefined,
		});
	});

	it.for([
		"packages/foo/tests/helpers/fake.ts",
		"packages/foo/vite.config.ts",
		"packages/testing/src/stryker.ts",
		"packages/vite-config/src/index.ts",
		"pnpm-lock.yaml",
	])("should force when %s changes", async (path, { expect, onTestFinished }) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		await completeRunAsync(workspace);
		workspace.write(path, "changed");

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: "test inputs changed",
		});
	});

	it("should force when a spec-named helper that a spec imports changes", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		workspace.write("packages/foo/tests/fixture.spec.ts", "helper");
		workspace.write(
			"packages/foo/src/a.spec.ts",
			'import { a } from "../tests/fixture.spec.ts";',
		);
		await completeRunAsync(workspace);
		workspace.write("packages/foo/tests/fixture.spec.ts", "changed");

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: "test inputs changed",
		});
	});

	it("should not force when a spec that no file imports changes", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		workspace.write("packages/foo/tests/fixture.spec.ts", "helper");
		workspace.write(
			"packages/foo/src/a.spec.ts",
			'import { a } from "../tests/fixture.spec.ts";',
		);
		workspace.write("packages/foo/src/b.spec.ts", "spec");
		await completeRunAsync(workspace);
		workspace.write("packages/foo/src/b.spec.ts", "changed");

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: undefined,
		});
	});

	it.for<[string, string]>([
		["packages/foo/tests/helpers/fake.ts", "packages/foo/tests/helpers/moved.ts"],
		["packages/testing/src/stryker.ts", "packages/testing/src/moved.ts"],
	])("should force when %s moves", async ([from, to], { expect, onTestFinished }) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		await completeRunAsync(workspace);
		renameSync(join(workspace.workspaceRoot, from), join(workspace.workspaceRoot, to));

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: "test inputs changed",
		});
	});

	it("should force again when the run deleted the report", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		const plan = await planSupportForceAsync(workspace);
		rmSync(join(workspace.packageDirectory, "reports", "stryker-incremental.json"), {
			force: true,
		});
		await plan.recordAsync();
		workspace.write("packages/foo/reports/stryker-incremental.json", "{}");

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: "no stored test-input fingerprint",
		});
	});

	it("should leave the fingerprint alone when a later run did not rewrite the report", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		await completeRunAsync(workspace);
		const supportPath = join(workspace.packageDirectory, "reports", "stryker-support.json");
		utimesSync(supportPath, PAST, PAST);
		const plan = await planSupportForceAsync(workspace);
		await plan.recordAsync();

		expect(statSync(supportPath).mtimeMs).toBe(PAST.getTime());
	});

	it("should leave the fingerprint alone when a later run deleted the report", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		await completeRunAsync(workspace);
		const supportPath = join(workspace.packageDirectory, "reports", "stryker-support.json");
		utimesSync(supportPath, PAST, PAST);
		const plan = await planSupportForceAsync(workspace);
		rmSync(join(workspace.packageDirectory, "reports", "stryker-incremental.json"));
		await plan.recordAsync();

		expect(statSync(supportPath).mtimeMs).toBe(PAST.getTime());
	});

	it.for([
		"packages/foo/src/index.ts",
		"packages/foo/src/index.spec.ts",
		"packages/foo/node_modules/dep/index.js",
		"packages/foo/dist/index.mjs",
		"packages/foo/coverage/index.html",
		"packages/foo/reports/mutation/mutation.html",
		"packages/foo/.stryker-tmp/sandbox-1/tests/helpers/fake.ts",
		"packages/testing/src/stryker.spec.ts",
		"packages/vite-config/src/index.spec.ts",
		"packages/bar/tests/helpers/fake.ts",
	])("should not force when %s changes", async (path, { expect, onTestFinished }) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		await completeRunAsync(workspace);
		workspace.write(path, "changed");

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: undefined,
		});
	});

	it.for(["{ broken", "1", "null", "{}", '{"fingerprint":1}'])(
		"should force when the stored fingerprint is %s",
		async (content, { expect, onTestFinished }) => {
			expect.assertions(1);

			const workspace = makeWorkspace(onTestFinished);
			workspace.write("packages/foo/reports/stryker-support.json", content);

			await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
				reason: "no stored test-input fingerprint",
			});
		},
	);

	it("should run without a lockfile", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		rmSync(join(workspace.workspaceRoot, "pnpm-lock.yaml"));
		await completeRunAsync(workspace);

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: undefined,
		});
	});

	it("should delete the report when it resets the package", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		await planSupportForceAsync(workspace);

		expect(
			existsSync(join(workspace.packageDirectory, "reports/stryker-incremental.json")),
		).toBeFalse();
	});

	it("should keep the report when nothing changed", async ({ expect, onTestFinished }) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		await completeRunAsync(workspace);
		await planSupportForceAsync(workspace);

		expect(
			existsSync(join(workspace.packageDirectory, "reports/stryker-incremental.json")),
		).toBeTrue();
	});

	it("should force again when a reset run stopped before it recorded and the input reverted", async ({
		expect,
		onTestFinished,
	}) => {
		expect.assertions(1);

		const workspace = makeWorkspace(onTestFinished);
		await completeRunAsync(workspace);
		workspace.write("packages/foo/tests/helpers/fake.ts", "changed");
		await planSupportForceAsync(workspace);
		workspace.write("packages/foo/reports/stryker-incremental.json", "{}");
		workspace.write("packages/foo/tests/helpers/fake.ts", "helper");

		await expect(planSupportForceAsync(workspace)).resolves.toMatchObject({
			reason: "no stored test-input fingerprint",
		});
	});
});
