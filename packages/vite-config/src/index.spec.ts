import { describe, it } from "vitest";

import { ignoreEntryPoint } from "./ignore-entry-point.ts";
import { sharedConfig, sortExports } from "./index.ts";

describe(sortExports, () => {
	it("should pin the root export as the first entry", ({ expect }) => {
		expect.assertions(1);

		const result = sortExports({
			".": { default: "./dist/index.mjs" },
			"./places": { default: "./dist/places.mjs" },
			"./universes": { default: "./dist/universes.mjs" },
		});

		expect(Object.keys(result)).toStrictEqual([".", "./places", "./universes"]);
	});

	it("should pin the root export first wherever it appears in the input", ({ expect }) => {
		expect.assertions(2);

		// Entry arrays keep this order; lint would sort object keys.
		const last = sortExports(
			Object.fromEntries([
				["./universes", { default: "./dist/universes.mjs" }],
				["./places", { default: "./dist/places.mjs" }],
				[".", { default: "./dist/index.mjs" }],
			]),
		);
		const middle = sortExports(
			Object.fromEntries([
				["./universes", { default: "./dist/universes.mjs" }],
				[".", { default: "./dist/index.mjs" }],
				["./places", { default: "./dist/places.mjs" }],
			]),
		);

		expect(Object.keys(last)).toStrictEqual([".", "./places", "./universes"]);
		expect(Object.keys(middle)).toStrictEqual([".", "./places", "./universes"]);
	});

	it("should sort ./package.json before subpaths that follow it alphabetically", ({ expect }) => {
		expect.assertions(1);

		const result = sortExports({
			".": { default: "./dist/index.mjs" },
			"./game-passes": { default: "./dist/game-passes.mjs" },
			"./package.json": "./package.json",
			"./places": { default: "./dist/places.mjs" },
			"./universes": { default: "./dist/universes.mjs" },
		});

		expect(Object.keys(result)).toStrictEqual([
			".",
			"./game-passes",
			"./package.json",
			"./places",
			"./universes",
		]);
	});

	it("should preserve the value associated with each entry", ({ expect }) => {
		expect.assertions(1);

		const result = sortExports({
			".": { default: "./dist/index.mjs", source: "./src/index.ts" },
			"./package.json": "./package.json",
			"./places": { default: "./dist/places.mjs", source: "./src/places.ts" },
		});

		expect(result).toStrictEqual({
			".": { default: "./dist/index.mjs", source: "./src/index.ts" },
			"./package.json": "./package.json",
			"./places": { default: "./dist/places.mjs", source: "./src/places.ts" },
		});
	});

	it("should return the same order for already-sorted input", ({ expect }) => {
		expect.assertions(1);

		const input = {
			".": { default: "./dist/index.mjs" },
			"./package.json": "./package.json",
			"./places": { default: "./dist/places.mjs" },
		};

		expect(Object.keys(sortExports(input))).toStrictEqual(Object.keys(input));
	});

	it("should return a single-entry map containing only the root export", ({ expect }) => {
		expect.assertions(1);

		const result = sortExports({ ".": { default: "./dist/index.mjs" } });

		expect(Object.keys(result)).toStrictEqual(["."]);
	});
});

describe("sharedConfig", () => {
	it("should keep the default test excludes", ({ expect }) => {
		expect.assertions(1);

		expect(sharedConfig.test.exclude).toStrictEqual(
			expect.arrayContaining(["**/node_modules/**", "**/.git/**"]),
		);
	});

	it("should exclude leftover Stryker sandboxes from test collection", ({ expect }) => {
		expect.assertions(1);

		expect(sharedConfig.test.exclude).toContain("**/.stryker-tmp/**");
	});

	it("should drop entry-point guards from coverage", ({ expect }) => {
		expect.assertions(1);

		expect(sharedConfig.test.coverage.ignoreNode).toBe(ignoreEntryPoint);
	});
});
