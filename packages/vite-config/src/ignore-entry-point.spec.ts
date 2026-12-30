import { parseSync } from "vite-plus";
import { describe, it } from "vitest";

import { type CoverageNode, ignoreEntryPoint } from "./ignore-entry-point.ts";

function statementsOf(source: string): Array<CoverageNode> {
	return parseSync("entry.ts", source).program.body;
}

function firstStatement(source: string): CoverageNode {
	const [statement] = statementsOf(source);
	if (statement === undefined) {
		throw new Error(`no statement in: ${source}`);
	}

	return statement;
}

function firstInFunction(source: string): CoverageNode {
	const declaration = firstStatement(`function f() { ${source} }`);
	if (declaration.type !== "FunctionDeclaration" || !declaration.body) {
		throw new Error("expected a function declaration");
	}

	return declaration.body.body[0]!;
}

function firstInMethod(source: string): CoverageNode {
	const declaration = firstStatement(`class A { #main; m() { ${source} } }`);
	if (declaration.type !== "ClassDeclaration") {
		throw new Error("expected a class declaration");
	}

	const method = declaration.body.body[1];
	if (method?.type !== "MethodDefinition" || !method.value.body) {
		throw new Error("expected a method");
	}

	return method.value.body.body[0]!;
}

describe(ignoreEntryPoint, () => {
	it("should ignore an if statement guarded by import.meta.main", ({ expect }) => {
		expect.assertions(1);

		const node = firstStatement("if (import.meta.main) { run(); }");

		expect(ignoreEntryPoint(node)).toBe("ignore-this-and-nested-nodes");
	});

	it("should ignore the guard after the SSR transform rewrites import.meta", ({ expect }) => {
		expect.assertions(1);

		const node = firstStatement("if (__vite_ssr_import_meta__.main) { run(); }");

		expect(ignoreEntryPoint(node)).toBe("ignore-this-and-nested-nodes");
	});

	it("should keep nodes that are not if statements", ({ expect }) => {
		expect.assertions(1);

		expect(ignoreEntryPoint(firstStatement("import.meta.main;"))).toBe(false);
	});

	it("should keep an if statement whose test is not a member expression", ({ expect }) => {
		expect.assertions(1);

		expect(ignoreEntryPoint(firstStatement("if (main) { run(); }"))).toBe(false);
	});

	it("should keep a computed import.meta access", ({ expect }) => {
		expect.assertions(1);

		const node = firstStatement('if (import.meta["main"]) { run(); }');

		expect(ignoreEntryPoint(node)).toBe(false);
	});

	it("should keep an import.meta property other than main", ({ expect }) => {
		expect.assertions(1);

		expect(ignoreEntryPoint(firstStatement("if (import.meta.env) { run(); }"))).toBe(false);
	});

	it("should keep a private main field", ({ expect }) => {
		expect.assertions(1);

		expect(ignoreEntryPoint(firstInMethod("if (this.#main) { run(); }"))).toBe(false);
	});

	it("should keep a main property on another meta property", ({ expect }) => {
		expect.assertions(1);

		const node = firstInFunction("if (new.target.main) { run(); }");

		expect(ignoreEntryPoint(node)).toBe(false);
	});

	it("should keep a main property on another identifier", ({ expect }) => {
		expect.assertions(1);

		expect(ignoreEntryPoint(firstStatement("if (module.main) { run(); }"))).toBe(false);
	});

	it("should keep a main property on a non-identifier object", ({ expect }) => {
		expect.assertions(1);

		expect(ignoreEntryPoint(firstStatement("if (this.main) { run(); }"))).toBe(false);
	});
});
