import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "vitest";

const FIXTURES = path.resolve(import.meta.dirname, "..", "tests", "integration", "fixtures");
// Type-only statements, which type stripping erases.
const TYPE_ONLY_STATEMENT = /^\s*(?:import|export)\s+type\b[^;]*;/gm;
const WORKSPACE_SPECIFIER = /["']@bedrock-rbx\//;

function hasRuntimeWorkspaceImport(source: string): boolean {
	return WORKSPACE_SPECIFIER.test(source.replaceAll(TYPE_ONLY_STATEMENT, ""));
}

describe("integration config fixtures", () => {
	// c12 loads these through Node, outside Vite. A value import of a workspace
	// package would run its source natively and corrupt the merged coverage.
	it("should not import a workspace package at runtime", ({ expect }) => {
		expect.assertions(2);

		const files = globSync("*/bedrock.config.{ts,mts,js,mjs}", { cwd: FIXTURES });
		const offenders = files.filter((file) => {
			return hasRuntimeWorkspaceImport(readFileSync(path.join(FIXTURES, file), "utf8"));
		});

		expect(files.length).toBeGreaterThan(0);
		expect(offenders).toStrictEqual([]);
	});

	it.for([
		'import { defineConfig } from "@bedrock-rbx/core";',
		'  import { defineConfig } from "@bedrock-rbx/core";',
		'import "@bedrock-rbx/core";',
		"import {\n\tdefineConfig,\n} from '@bedrock-rbx/core';",
		'export { defineConfig } from "@bedrock-rbx/core";',
		'export * from "@bedrock-rbx/core";',
		'const core = await import("@bedrock-rbx/core");',
	])("should flag the runtime import %j", (source, { expect }) => {
		expect.assertions(1);

		expect(hasRuntimeWorkspaceImport(source)).toBeTrue();
	});

	it.for([
		'import type { BedrockConfig } from "@bedrock-rbx/core";',
		'  import type { BedrockConfig } from "@bedrock-rbx/core";',
		"import type {\n\tBedrockConfig,\n} from '@bedrock-rbx/core';",
		'export type { BedrockConfig } from "@bedrock-rbx/core";',
		'import { join } from "node:path";',
	])("should allow the type-only or external import %j", (source, { expect }) => {
		expect.assertions(1);

		expect(hasRuntimeWorkspaceImport(source)).toBeFalse();
	});
});
