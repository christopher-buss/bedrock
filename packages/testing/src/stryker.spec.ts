// cspell:ignore Instrumenter
import {
	type Mutant,
	type MutantTestPlan,
	PlanKind,
	type StrykerOptions,
} from "@stryker-mutator/api/core";
import { type TestResult, TestStatus } from "@stryker-mutator/api/test-runner";

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, it } from "vitest";

interface TestCoverageLike {
	readonly hasCoverage: boolean;
	hasStaticCoverage(mutantId: string): boolean;
	readonly hitsByMutantId: Map<string, number>;
	readonly testsById: Map<string, TestResult>;
	readonly testsByMutantId: Map<string, Set<TestResult>>;
}

interface ReporterLike {
	onMutationTestingPlanReady(event: {
		readonly mutantPlans: ReadonlyArray<MutantTestPlan>;
	}): void;
}

interface SandboxLike {
	sandboxFileFor(fileName: string): string;
}

interface ProjectLike {
	readonly incrementalReport: undefined;
	readonly testFiles: ReadonlyArray<string>;
}

type PlannerOptions = Pick<
	StrykerOptions,
	"disableBail" | "ignoreStatic" | "timeoutFactor" | "timeoutMS" | "warnings"
>;

interface LoggerLike {
	isWarningEnabled(): boolean;
	warn(message: string): void;
}

type PlannerConstructor = new (
	testCoverage: TestCoverageLike,
	incrementalDiffer: unknown,
	reporter: ReporterLike,
	sandbox: SandboxLike,
	project: ProjectLike,
	timeOverheadMS: number,
	options: PlannerOptions,
	logger: LoggerLike,
) => { makePlan(mutants: ReadonlyArray<Mutant>): Promise<ReadonlyArray<MutantTestPlan>> };

type PlannerModule = Record<typeof PLANNER_EXPORT, PlannerConstructor>;

interface InjectorLike {
	injectClass(constructor: { readonly name: string }): unknown;
	injectFunction(factory: { readonly name: string }): unknown;
	provideClass(): never;
	resolve(token: string): unknown;
}

interface StrykerRunArgs {
	readonly cliOptions: object;
	readonly targetMutatePatterns: undefined;
}

interface StrykerModule {
	readonly Stryker: {
		run(injector: InjectorLike, args: StrykerRunArgs): Promise<ReadonlyArray<unknown>>;
	};
}

type InstrumenterExecutorConstructor = new (
	injector: InjectorLike,
	project: { files: Map<string, never>; filesToMutate: Map<string, never> },
	options: { ignorers: Array<string>; mutator: object },
	pluginCreator: { create(): object },
) => object;

interface InstrumenterExecutorModule {
	readonly MutantInstrumenterExecutor: InstrumenterExecutorConstructor;
}

const PLANNER_EXPORT = "MutantTestPlanner";
const require = createRequire(import.meta.url);

describe("stryker static mutant planning patch", () => {
	it("should ignore static mutants even when Vitest reports per-test coverage", async ({
		expect,
	}) => {
		expect.assertions(1);

		const plannerModule = await loadPlannerModule();
		const test = {
			id: "src/schema.spec.ts#should validate product keys",
			name: "should validate product keys",
			fileName: "src/schema.spec.ts",
			status: TestStatus.Success,
			timeSpentMs: 1,
		} satisfies TestResult;
		const mutant = {
			id: "7",
			fileName: "src/schema.ts",
			location: {
				end: { column: 8, line: 410 },
				start: { column: 3, line: 410 },
			},
			mutatorName: "StringLiteral",
			replacement: "``",
		} satisfies Mutant;

		const { MutantTestPlanner } = plannerModule;
		const planner = new MutantTestPlanner(
			{
				hasCoverage: true,
				hasStaticCoverage: () => true,
				hitsByMutantId: new Map([[mutant.id, 2]]),
				testsById: new Map([[test.id, test]]),
				testsByMutantId: new Map([[mutant.id, new Set([test])]]),
			},
			{},
			{ onMutationTestingPlanReady: () => {} },
			{ sandboxFileFor: (fileName) => fileName },
			{ incrementalReport: undefined, testFiles: [] },
			0,
			{
				disableBail: false,
				ignoreStatic: true,
				timeoutFactor: 1.5,
				timeoutMS: 5_000,
				warnings: false,
			},
			{ isWarningEnabled: () => false, warn: () => {} },
		);

		const [plan] = await planner.makePlan([mutant]);

		expect(plan).toMatchObject({
			mutant: {
				coveredBy: [test.id],
				static: true,
				status: "Ignored",
				statusReason: 'Static mutant (and "ignoreStatic" was enabled)',
			},
			plan: PlanKind.EarlyResult,
		});
	});
});

describe("stryker zero-mutant patch", () => {
	it("should skip checkers, sandbox and dry run when instrumentation yields no mutants", async ({
		expect,
	}) => {
		expect.assertions(3);

		const { Stryker } = await loadCoreModule("dist/src/stryker.js", isStrykerModule);
		const { MutantInstrumenterExecutor } = await loadCoreModule(
			"dist/src/process/2-mutant-instrumenter-executor.js",
			isInstrumenterExecutorModule,
		);
		const created: Array<string> = [];
		const logged: Array<string> = [];
		const logger = {
			debug: () => {},
			error: () => {},
			info: (message: string) => {
				logged.push(message);
			},
			isTraceEnabled: () => false,
		};
		const executorInjector: InjectorLike = {
			injectClass: () => {
				throw new Error("should not create anything past instrumentation");
			},
			injectFunction: (factory) => {
				created.push(factory.name);
				return { instrument: async () => ({ files: [], mutants: [] }) };
			},
			provideClass: () => {
				throw new Error("should not provide checkers or a sandbox");
			},
			resolve: () => ({ removeDuringDisposal: true }),
		};
		const prepared: InjectorLike = {
			...executorInjector,
			injectClass: (constructor) => {
				created.push(constructor.name);
				return new MutantInstrumenterExecutor(
					executorInjector,
					{ files: new Map(), filesToMutate: new Map() },
					{ ignorers: [], mutator: {} },
					{ create: () => ({}) },
				);
			},
			resolve: () => ({ cleanTempDir: "always" }),
		};
		const runInjector: InjectorLike = {
			...executorInjector,
			injectClass: () => ({ execute: async () => prepared }),
			resolve: () => () => logger,
		};

		const results = await Stryker.run(runInjector, {
			cliOptions: {},
			targetMutatePatterns: undefined,
		});

		expect(results).toStrictEqual([]);
		expect(created).toStrictEqual(["MutantInstrumenterExecutor", "createInstrumenter"]);
		expect(logged).toContainEqual(expect.stringContaining("No mutants"));
	});
});

function isPlannerModule(value: unknown): value is PlannerModule {
	if (typeof value !== "object" || !value) {
		return false;
	}

	return PLANNER_EXPORT in value && typeof value[PLANNER_EXPORT] === "function";
}

async function loadPlannerModule(): Promise<PlannerModule> {
	const packageJsonPath = require.resolve("@stryker-mutator/core/package.json");
	// Stryker does not expose the planner publicly; this test verifies our pnpm
	// patch against the exact internal file it modifies.
	const plannerPath = join(dirname(packageJsonPath), "dist/src/mutants/mutant-test-planner.js");
	const module: unknown = await import(pathToFileURL(plannerPath).href);

	if (!isPlannerModule(module)) {
		throw new Error("Could not load Stryker MutantTestPlanner");
	}

	return module;
}

function hasFunction(value: unknown, key: string): boolean {
	return typeof value === "object" && value !== null && key in value;
}

function isStrykerModule(value: unknown): value is StrykerModule {
	return hasFunction(value, "Stryker");
}

function isInstrumenterExecutorModule(value: unknown): value is InstrumenterExecutorModule {
	return hasFunction(value, "MutantInstrumenterExecutor");
}

async function loadCoreModule<T>(
	relativePath: string,
	guard: (value: unknown) => value is T,
): Promise<T> {
	const packageJsonPath = require.resolve("@stryker-mutator/core/package.json");
	// The patched files are internal to Stryker; load the exact dist file.
	const modulePath = join(dirname(packageJsonPath), relativePath);
	const module: unknown = await import(pathToFileURL(modulePath).href);
	if (!guard(module)) {
		throw new Error(`Could not load Stryker ${relativePath}`);
	}

	return module;
}
