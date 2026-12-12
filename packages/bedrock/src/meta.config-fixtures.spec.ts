import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "vitest";

const FIXTURES = path.resolve(import.meta.dirname, "..", "tests", "integration", "fixtures");
// Any value import or re-export. Only `import type`, which type stripping
// erases, is allowed.
const RUNTIME_IMPORT =
	/^(?:import\s+(?!type\b)|export\s)[^;]*from\s+["']@bedrock-rbx\/|\bimport\(\s*["']@bedrock-rbx\//m;

describe("integration config fixtures", () => {
	// c12 loads these through Node, outside Vite. A value import of a workspace
	// package would run its source natively and corrupt the merged coverage.
	it("should not import a workspace package at runtime", ({ expect }) => {
		expect.assertions(2);

		const files = globSync("*/bedrock.config.{ts,mts,js,mjs}", { cwd: FIXTURES });
		const offenders = files.filter((file) => {
			return RUNTIME_IMPORT.test(readFileSync(path.join(FIXTURES, file), "utf8"));
		});

		expect(files.length).toBeGreaterThan(0);
		expect(offenders).toStrictEqual([]);
	});
});
