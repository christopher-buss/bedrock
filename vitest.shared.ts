import process from "node:process";
import {
	configDefaults,
	type TestProjectInlineConfiguration,
	type ViteUserConfig,
} from "vitest/config";

const CONDITIONS = ["source", "module", "default"];

const GUARD_SETUP_FILES = [
	"@bedrock-rbx/testing/no-process-start",
	"@bedrock-rbx/testing/no-disk-write",
	"@bedrock-rbx/testing/no-socket-connect",
];

/** Vitest project settings for the unit tier. */
export const unitProject = {
	extends: true,
	test: {
		name: "unit",
		include: ["src/**/*.spec.ts"],
		setupFiles: GUARD_SETUP_FILES,
	},
} satisfies TestProjectInlineConfiguration;

/** Vitest project settings for the integration tier. */
export const integrationProject = {
	extends: true,
	test: {
		name: "integration",
		include: ["tests/integration/**/*.spec.ts"],
		setupFiles: GUARD_SETUP_FILES,
	},
} satisfies TestProjectInlineConfiguration;

/** Vitest config every package's `vitest.config.ts` extends. */
export const sharedConfig = {
	resolve: {
		conditions: CONDITIONS,
	},
	ssr: {
		resolve: {
			conditions: CONDITIONS,
			externalConditions: CONDITIONS,
		},
	},
	test: {
		clearMocks: true,
		coverage: {
			exclude: [
				"src/**/*.d.ts",
				"src/**/*.test.{ts,tsx}",
				"src/**/*.spec.{ts,tsx}",
				"src/**/*.spec-d.ts",
				"src/**/__tests__/**",
				"src/**/__fixtures__/**",
				"src/main.ts",
				"src/cli/run.ts",
			],
			include: ["src/**/*.{ts,tsx}"],
			provider: "v8",
			reporter: ["text", "json", "html"],
			thresholds: {
				branches: 100,
				functions: 100,
				lines: 100,
				statements: 100,
			},
		},
		// A Stryker sandbox copies every spec; collecting it runs them twice.
		exclude: [...configDefaults.exclude, "**/.stryker-tmp/**"],
		globals: false,
		// Stryker attributes coverage to each test only when every file loads
		// its own modules.
		isolate: process.env["STRYKER_MUTATOR_WORKER"] !== undefined,
		passWithNoTests: true,
		pool: "threads",
		restoreMocks: true,
		// Workers start without the shell environment; a test sets what it needs.
		setupFiles: [
			"@bedrock-rbx/testing/isolated-environment",
			"@bedrock-rbx/testing/jest-extended",
		],
		slowTestThreshold: 30,
		typecheck: {
			checker: "tsgo",
		},
		unstubEnvs: true,
	},
} satisfies ViteUserConfig;

/** Vitest project settings for the type tests (`*.spec-d.ts`). */
export const typeProject = {
	extends: true,
	test: {
		name: "type",
		include: [],
		typecheck: {
			enabled: process.env["VITEST_TYPECHECK"] !== "false",
			include: ["src/**/*.spec-d.ts"],
			only: true,
		},
	},
} satisfies TestProjectInlineConfiguration;

/**
 * The test projects of a package: the `unit` and `integration` tiers, the `type`
 * tests, and an `unguarded` project for the specs outside them.
 * @param unguarded - Specs of a tier that still need a real process, disk or
 *   socket. They run in `unguarded` until they move out of the tier.
 * @returns The projects for the `test.projects` field of a package config.
 */
export function tierProjects(
	unguarded: ReadonlyArray<string> = [],
): Array<TestProjectInlineConfiguration> {
	return [
		{ ...unitProject, test: { ...unitProject.test, exclude: [...unguarded] } },
		{ ...integrationProject, test: { ...integrationProject.test, exclude: [...unguarded] } },
		{
			extends: true,
			test: {
				name: "unguarded",
				include: [
					"tests/*.spec.ts",
					"tests/!(integration)/**/*.spec.ts",
					"scripts/**/*.spec.ts",
					...unguarded,
				],
				testTimeout: 30_000,
			},
		},
		typeProject,
	];
}
