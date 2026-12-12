import { asResourceKey, asRobloxAssetId, type ClackPort } from "@bedrock-rbx/core";
import type { Result } from "@bedrock-rbx/ocale";

import { describe, it, vi } from "vitest";

import { createProg, type ProgDeps } from "#src/cli/index";
import { EMPTY_PLUGIN_REGISTRY } from "#src/core/plugin-registry";
import type { Config } from "#src/core/schema";
import type { DiffPreview, PreviewDiffError } from "#src/shell/preview-diff";
import { fakeClackPort } from "#tests/helpers/clack";
import {
	developerProductCurrent,
	gamePassCurrent,
	placeCurrent,
	universeCurrent,
} from "#tests/helpers/resources";

type LoadProjectFunc = NonNullable<ProgDeps["loadProject"]>;
type PreviewDiffFunc = NonNullable<ProgDeps["previewDiff"]>;
type ExitFunc = NonNullable<ProgDeps["exit"]>;

const fakeConfig: Config = {
	environments: { production: {}, staging: {} },
};

interface DiffHarness {
	readonly clack: ClackPort;
	readonly exitPromise: Promise<number>;
	readonly loadProject: ReturnType<typeof vi.fn<LoadProjectFunc>>;
	readonly previewDiff: ReturnType<typeof vi.fn<PreviewDiffFunc>>;
	readonly prog: ReturnType<typeof createProg>;
}

function emptyPreview(environment: string): DiffPreview {
	return { environment, ops: [], pendingRebuild: [], redactions: [] };
}

function buildHarness(
	previewResults: ReadonlyArray<Result<DiffPreview, PreviewDiffError>>,
): DiffHarness {
	let resolveExit!: (code: number) => void;
	const exitPromise = new Promise<number>((resolve) => {
		resolveExit = resolve;
	});
	const exit = vi.fn<ExitFunc>((code) => {
		resolveExit(code);
	});

	let callIndex = 0;
	const previewDiff = vi.fn<PreviewDiffFunc>(async () => {
		const next = previewResults[callIndex];
		callIndex += 1;
		if (next === undefined) {
			throw new Error("previewDiff invoked beyond scripted results");
		}

		return next;
	});
	const loadProject = vi.fn<LoadProjectFunc>(async () => {
		return { data: { config: fakeConfig, plugins: EMPTY_PLUGIN_REGISTRY }, success: true };
	});

	const clack = fakeClackPort();
	const prog = createProg({ clack, exit, loadProject, previewDiff });
	return { clack, exitPromise, loadProject, previewDiff, prog };
}

function dispatch(prog: ReturnType<typeof createProg>, argv: ReadonlyArray<string>): void {
	prog.parse(["node", "bedrock", ...argv]);
}

describe("cli diff dispatch", () => {
	it("should render declaration cleanup advice without treating unknown state as safe", async ({
		expect,
	}) => {
		expect.assertions(5);

		const harness = buildHarness([
			{
				data: {
					...emptyPreview("production"),
					declarationReports: [
						{
							key: asResourceKey("gone"),
							activeEnvironments: [],
							declaration: "retired",
							oldKey: asResourceKey("gone"),
							resourceKind: "gamePass",
							unknownEnvironments: [],
						},
						{
							key: asResourceKey("vip-plus"),
							activeEnvironments: ["staging", "qa"],
							declaration: "movedFrom",
							oldKey: asResourceKey("vip"),
							resourceKind: "gamePass",
							unknownEnvironments: ["development", "preview"],
						},
						{
							key: asResourceKey("old-place"),
							activeEnvironments: [],
							declaration: "retired",
							environment: "staging",
							oldKey: asResourceKey("old-place"),
							resourceKind: "place",
							unknownEnvironments: ["development"],
						},
					],
				},
				success: true,
			},
		]);
		dispatch(harness.prog, ["diff", "--env", "production"]);

		await expect(harness.exitPromise).resolves.toBe(0);
		expect(harness.clack.logMessage).toHaveBeenCalledWith(
			"gamePass:gone retired: Safe to drop declaration (absent from every environment's persisted state).",
		);
		expect(harness.clack.logMessage).toHaveBeenCalledWith(
			'gamePass:vip-plus movedFrom "vip": Still active in: staging, qa. Unknown in: development, preview.',
		);
		expect(harness.clack.logMessage).toHaveBeenCalledWith(
			'place:old-place retired (environment "staging"): Unknown in: development.',
		);
		expect(harness.clack.logSuccess).toHaveBeenCalledWith('No drift for "production"');
	});

	it("should route 'diff --env production --config ./b.config.ts' through the action with the parsed options", async ({
		expect,
	}) => {
		expect.assertions(3);

		const harness = buildHarness([{ data: emptyPreview("production"), success: true }]);

		dispatch(harness.prog, [
			"diff",
			"--env",
			"production",
			"--config",
			"./bedrock.staging.config.ts",
		]);
		const code = await harness.exitPromise;

		expect(harness.loadProject).toHaveBeenCalledExactlyOnceWith({
			configFile: "./bedrock.staging.config.ts",
		});
		expect(harness.previewDiff).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({ config: fakeConfig, environment: "production" }),
		);
		expect(code).toBe(0);
	});

	it("should call previewDiff once per --env and exit 1 when any env fails", async ({
		expect,
	}) => {
		expect.assertions(2);

		const harness = buildHarness([
			{ data: emptyPreview("production"), success: true },
			{
				err: { environment: "staging", kind: "stateNotConfigured" },
				success: false,
			},
		]);

		dispatch(harness.prog, ["diff", "--env", "production", "--env", "staging"]);
		const code = await harness.exitPromise;

		expect(harness.previewDiff).toHaveBeenCalledTimes(2);
		expect(code).toBe(1);
	});

	it("should list untrack operations with each item's name and Roblox ID", async ({ expect }) => {
		expect.assertions(5);

		const currents = [
			gamePassCurrent(),
			developerProductCurrent(),
			placeCurrent({ displayName: "Lobby" }),
			placeCurrent({ key: asResourceKey("unnamed"), placeId: asRobloxAssetId("42") }),
		];
		const harness = buildHarness([
			{
				data: {
					...emptyPreview("production"),
					ops: currents.map((current) => {
						return {
							key: current.key,
							current,
							type: "untrack",
						};
					}),
				},
				success: true,
			},
		]);
		dispatch(harness.prog, ["diff", "--env", "production"]);
		const code = await harness.exitPromise;

		expect(code).toBe(0);
		expect(harness.clack.logMessage).toHaveBeenCalledWith(
			expect.stringContaining("- gamePass:vip-pass VIP Pass (id 9876543210) untrack"),
		);
		expect(harness.clack.logMessage).toHaveBeenCalledWith(
			expect.stringContaining("- developerProduct:gem-pack Gem Pack (id 8172635495) untrack"),
		);
		expect(harness.clack.logMessage).toHaveBeenCalledWith(
			expect.stringContaining("- place:start-place Lobby (id 4711) untrack"),
		);
		expect(harness.clack.logMessage).toHaveBeenCalledWith(
			expect.stringContaining("- place:unnamed unnamed (id 42) untrack"),
		);
	});

	it("should list a retire with the current name and Roblox ID", async ({ expect }) => {
		expect.assertions(2);

		const current = gamePassCurrent();
		const harness = buildHarness([
			{
				data: {
					...emptyPreview("production"),
					ops: [{ key: current.key, current, type: "retire" }],
				},
				success: true,
			},
		]);
		dispatch(harness.prog, ["diff", "--env", "production"]);

		await expect(harness.exitPromise).resolves.toBe(0);
		expect(harness.clack.logMessage).toHaveBeenCalledWith(
			expect.stringContaining("- gamePass:vip-pass VIP Pass (id 9876543210) retire"),
		);
	});

	it("should say a provisioned place retire leaves the place live on Roblox", async ({
		expect,
	}) => {
		expect.assertions(3);

		const { placeId: _adopted, ...provisionedFields } = placeCurrent();
		const current = {
			...provisionedFields,
			outputs: { placeId: asRobloxAssetId("4711"), versionNumber: 1 },
		};
		const untracked = {
			...current,
			key: asResourceKey("old"),
			outputs: { placeId: asRobloxAssetId("42"), versionNumber: 1 },
		};
		const harness = buildHarness([
			{
				data: {
					...emptyPreview("production"),
					ops: [
						{ key: current.key, current, type: "retire" },
						{ key: untracked.key, current: untracked, type: "untrack" },
					],
				},
				success: true,
			},
		]);
		dispatch(harness.prog, ["diff", "--env", "production"]);

		await expect(harness.exitPromise).resolves.toBe(0);
		expect(harness.clack.logMessage).toHaveBeenCalledWith(
			"- place:start-place start-place (id 4711) retire; the place stays live on Roblox: Open Cloud cannot delete it",
		);
		expect(harness.clack.logMessage).toHaveBeenCalledWith("- place:old old (id 42) untrack");
	});

	it("should say a provisioned universe retire leaves the universe live on Roblox", async ({
		expect,
	}) => {
		expect.assertions(2);

		const { universeId: _named, ...fields } = universeCurrent();
		const current = {
			...fields,
			displayName: undefined,
			outputs: { rootPlaceId: asRobloxAssetId("4711"), universeId: asRobloxAssetId("900") },
		};
		const harness = buildHarness([
			{
				data: {
					...emptyPreview("production"),
					ops: [{ key: current.key, current, type: "retire" }],
				},
				success: true,
			},
		]);
		dispatch(harness.prog, ["diff", "--env", "production"]);

		await expect(harness.exitPromise).resolves.toBe(0);
		expect(harness.clack.logMessage).toHaveBeenCalledWith(
			"- universe:main main (id 900) retire; the universe stays live on Roblox: Open Cloud cannot delete it",
		);
	});
});
