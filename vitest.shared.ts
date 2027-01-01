import process from "node:process";
import { configDefaults, type ViteUserConfig } from "vitest/config";

const CONDITIONS = ["source", "module", "default"];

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
		coverage: {
			exclude: [
				"src/**/*.d.ts",
				"src/**/*.test.{ts,tsx}",
				"src/**/*.spec.{ts,tsx}",
				"src/**/*.spec-d.ts",
				"src/**/__tests__/**",
				"src/**/__fixtures__/**",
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
		isolate: false,
		passWithNoTests: true,
		pool: "threads",
		restoreMocks: true,
		// Workers start without the shell environment; a test sets what it needs.
		setupFiles: [
			"@bedrock-rbx/testing/isolated-environment",
			"@bedrock-rbx/testing/jest-extended",
		],
		typecheck: {
			checker: "tsgo",
			enabled: process.env["VITEST_TYPECHECK"] !== "false",
		},
	},
} satisfies ViteUserConfig;
