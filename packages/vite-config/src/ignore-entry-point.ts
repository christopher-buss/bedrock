import type { CoverageOptions } from "vite-plus/test/node";

/** An AST node as the v8 coverage provider passes it to `ignoreNode`. */
export type CoverageNode = Parameters<NonNullable<CoverageOptions["ignoreNode"]>>[0];

/** Vite's SSR transform rewrites `import.meta` to this identifier. */
const SSR_IMPORT_META = "__vite_ssr_import_meta__";

/**
 * Drops an `if (import.meta.main) { … }` block from coverage. Entry files put
 * their process wiring in that block; tests import the module, so the block
 * never runs under test. Matches both the source form and the form Vite's SSR
 * transform emits.
 * @param node - The node the coverage provider asks about.
 * @returns `"ignore-this-and-nested-nodes"` for the guard, otherwise `false`.
 */
export function ignoreEntryPoint(node: CoverageNode): "ignore-this-and-nested-nodes" | false {
	if (
		node.type !== "IfStatement" ||
		node.test.type !== "MemberExpression" ||
		node.test.computed
	) {
		return false;
	}

	const { object, property } = node.test;
	if (property.type !== "Identifier" || property.name !== "main") {
		return false;
	}

	const isImportMeta =
		object.type === "MetaProperty"
			? object.meta.name === "import"
			: object.type === "Identifier" && object.name === SSR_IMPORT_META;

	return isImportMeta ? "ignore-this-and-nested-nodes" : false;
}
