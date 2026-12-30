import { PluginKind } from "@stryker-mutator/api/plugin";

import { describe, it } from "vitest";

import {
	ENTRY_POINT_IGNORER,
	entryPointIgnorer,
	type EntryPointNode,
	strykerPlugins,
} from "./stryker-ignore-entry-point.ts";

const IMPORT_META: EntryPointNode = {
	meta: { name: "import", type: "Identifier" },
	property: { name: "meta", type: "Identifier" },
	type: "MetaProperty",
};
const MAIN: EntryPointNode = { name: "main", type: "Identifier" };

function guardOn(object: EntryPointNode, property: EntryPointNode): EntryPointNode {
	return {
		test: { computed: false, object, property, type: "MemberExpression" },
		type: "IfStatement",
	};
}

function computedGuardOn(object: EntryPointNode, property: EntryPointNode): EntryPointNode {
	return {
		test: { computed: true, object, property, type: "MemberExpression" },
		type: "IfStatement",
	};
}

function ignores(node: EntryPointNode): string | undefined {
	return entryPointIgnorer.shouldIgnore({ node });
}

describe("entryPointIgnorer", () => {
	it("should ignore an if statement guarded by import.meta.main", ({ expect }) => {
		expect.assertions(1);

		expect(ignores(guardOn(IMPORT_META, MAIN))).toBe(
			"Entry-point wiring under `if (import.meta.main)` runs only as a process.",
		);
	});

	it("should keep nodes that are not if statements", ({ expect }) => {
		expect.assertions(1);

		expect(ignores({ type: "ExpressionStatement" })).toBeUndefined();
	});

	it("should keep a loop guarded by import.meta.main", ({ expect }) => {
		expect.assertions(1);

		const guard = guardOn(IMPORT_META, MAIN);

		expect(ignores({ ...guard, type: "WhileStatement" })).toBeUndefined();
	});

	it("should keep an if statement whose test is not a member expression", ({ expect }) => {
		expect.assertions(1);

		expect(ignores({ test: MAIN, type: "IfStatement" })).toBeUndefined();
	});

	it("should keep a computed import.meta access", ({ expect }) => {
		expect.assertions(1);

		const key = { type: "StringLiteral", value: "main" };

		expect(ignores(computedGuardOn(IMPORT_META, key))).toBeUndefined();
	});

	it("should keep a computed access keyed by a main identifier", ({ expect }) => {
		expect.assertions(1);

		expect(ignores(computedGuardOn(IMPORT_META, MAIN))).toBeUndefined();
	});

	it("should keep an import.meta property other than main", ({ expect }) => {
		expect.assertions(1);

		expect(ignores(guardOn(IMPORT_META, { name: "env", type: "Identifier" }))).toBeUndefined();
	});

	it("should keep a private main field", ({ expect }) => {
		expect.assertions(1);

		const field = { id: { name: "main", type: "Identifier" }, type: "PrivateName" };

		expect(ignores(guardOn({ type: "ThisExpression" }, field))).toBeUndefined();
	});

	it("should keep a main property on another meta property", ({ expect }) => {
		expect.assertions(1);

		const targetMeta = {
			meta: { name: "new", type: "Identifier" },
			property: { name: "target", type: "Identifier" },
			type: "MetaProperty",
		};

		expect(ignores(guardOn(targetMeta, MAIN))).toBeUndefined();
	});

	it("should keep a main property on an identifier", ({ expect }) => {
		expect.assertions(1);

		expect(ignores(guardOn({ name: "module", type: "Identifier" }, MAIN))).toBeUndefined();
	});
});

describe("strykerPlugins", () => {
	it("should declare the ignorer under its configured name", ({ expect }) => {
		expect.assertions(1);

		expect(strykerPlugins).toStrictEqual([
			{ name: ENTRY_POINT_IGNORER, kind: PluginKind.Ignore, value: entryPointIgnorer },
		]);
	});

	it("should name the ignorer for the ignorers option", ({ expect }) => {
		expect.assertions(1);

		expect(ENTRY_POINT_IGNORER).toBe("import-meta-main");
	});
});
