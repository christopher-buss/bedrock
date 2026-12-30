import { declareValuePlugin, PluginKind } from "@stryker-mutator/api/plugin";

/** The name to list under Stryker's `ignorers` option. */
export const ENTRY_POINT_IGNORER = "import-meta-main";

/**
 * The parts of a Babel node the ignorer reads. Stryker hands ignorers a
 * Babel `NodePath`; the ignorer reads its `node`.
 */
export interface EntryPointNode {
	/** Identifier name, e.g. `main` or `import`. */
	readonly name?: string;
	/** Whether a member expression uses bracket access. */
	readonly computed?: boolean;
	/** The `import` keyword of a meta property. */
	readonly meta?: EntryPointNode;
	/** The object of a member expression. */
	readonly object?: EntryPointNode;
	/** The property of a member expression. */
	readonly property?: EntryPointNode;
	/** The condition of an if statement. */
	readonly test?: EntryPointNode;
	/** The Babel node type. */
	readonly type: string;
}

const REASON = "Entry-point wiring under `if (import.meta.main)` runs only as a process.";

function isImportMetaMain(test: EntryPointNode | undefined): boolean {
	if (test?.type !== "MemberExpression" || test.computed === true) {
		return false;
	}

	return (
		test.property?.type === "Identifier" &&
		test.property.name === "main" &&
		test.object?.type === "MetaProperty" &&
		test.object.meta?.name === "import"
	);
}

/**
 * Skips mutants inside `if (import.meta.main) { … }`. Entry files keep their
 * process wiring there; tests import the module, so no test can reach it.
 */
export const entryPointIgnorer = {
	/**
	 * Tells Stryker whether to skip a node and everything inside it.
	 * @param path - The Babel path Stryker visits.
	 * @param path.node - The node at that path.
	 * @returns The reason to skip, or `undefined` to mutate as usual.
	 */
	shouldIgnore({ node }: { readonly node: EntryPointNode }): string | undefined {
		return node.type === "IfStatement" && isImportMetaMain(node.test) ? REASON : undefined;
	},
};

export const strykerPlugins = [
	declareValuePlugin(PluginKind.Ignore, ENTRY_POINT_IGNORER, entryPointIgnorer),
];
