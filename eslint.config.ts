import isentinel, { GLOB_MARKDOWN_CODE, GLOB_SRC } from "@isentinel/eslint-config";

export default isentinel(
	{
		name: "bedrock/root",
		flawless: true,
		ignores: [
			"!.claude",
			"!.claude/settings.json",
			"!.claude/hooks/**",
			"**/*.example.spec.ts",
			"**/vendor/**",
			"examples/*/src/**",
			"packages/bedrock/tests/fixtures/**/*.yml",
			"packages/bedrock/tests/fixtures/codegen/**",
			"packages/open-cloud/src/locales/data.generated.ts",
			".mise/locks/**",
		],
		namedConfigs: true,
		pnpm: true,
		roblox: false,
		test: {
			vitest: {
				extended: true,
				overrides: {
					"flawless/prefer-ending-with-an-expect": [
						"error",
						{
							assertFunctionNames: [
								"expect",
								"expectTypeOf",
								"expectValid",
								"expectInvalid",
								"expectParseFailed",
							],
						},
					],
				},
				typecheck: true,
			},
		},
		type: "package",
		typescript: { erasableOnly: true },
		unicorn: {
			nameReplacements: {
				// "Deps" is the established suffix for injected-dependency
				// records across the repo; the full word trips id-length
				// (> 30 chars) on longer adapter names.
				deps: false,
			},
		},
	},
	{
		name: "project/config",
		files: ["*.config.{ts,js}"],
		rules: {
			"flawless/naming-convention": "off",
		},
	},
	{
		name: "project/github-required-filenames",
		files: [".github/FUNDING.{yml,yaml}", ".github/ISSUE_TEMPLATE/**"],
		rules: {
			"unicorn/filename-case": "off",
		},
	},
	{
		name: "project/src",
		files: [`packages/*/*/${GLOB_SRC}`],
		rules: {
			"better-max-params/better-max-params": ["error", { func: 2 }],
			"unicorn/no-null": "error",
		},
	},
	{
		// These files declare async symbols that are reachable from a
		// published barrel, so their names are the package's public API and
		// cannot take the Async suffix. The rule reports at the declaration
		// site, never on a re-export, so the exemption has to live here
		// rather than on `src/index.ts`. Interface members are not reported
		// at all, so the ports need no entry.
		name: "project/public-api-async-names",
		files: [
			"packages/bedrock/src/adapters/badge-driver.ts",
			"packages/bedrock/src/adapters/developer-product-driver.ts",
			"packages/bedrock/src/adapters/fs-codegen-writer.ts",
			"packages/bedrock/src/adapters/game-pass-driver.ts",
			"packages/bedrock/src/adapters/gist-state-adapter.ts",
			"packages/bedrock/src/adapters/place-driver.ts",
			"packages/bedrock/src/adapters/universe-driver.ts",
			"packages/bedrock/src/cli/dispatch-override.ts",
			"packages/bedrock/src/shell/apply-ops.ts",
			"packages/bedrock/src/shell/build-desired.ts",
			"packages/bedrock/src/shell/deploy.ts",
			"packages/bedrock/src/shell/migrate-mantle-state.ts",
			"packages/open-cloud/src/resources/*/client.ts",
			"packages/open-cloud/src/resources/*/*-group.ts",
			"packages/open-cloud/tests/helpers/**/*.ts",
		],
		rules: {
			"small-rules/require-async-suffix": "off",
		},
	},
	{
		// Code fences in prose illustrate the published surface, so suffixing
		// their async names would put the docs at odds with the real API, and
		// they show a whole flow end-to-end rather than production-shaped
		// functions, so the length cap does not apply.
		name: "project/docs-snippets",
		files: [`docs/**/*.md/**/${GLOB_SRC}`],
		rules: {
			"flawless/max-lines-per-function": "off",
			"small-rules/require-async-suffix": "off",
		},
	},
	{
		// Async member names dictated by a contract this code implements
		// rather than owns: driven-port fakes (`ResourceDriver.create`,
		// `StatePort.read`/`write`, `CodegenWriterPort.write`) and
		// the `HttpClient.request` transport.
		name: "project/contract-async-names",
		files: [
			"apps/e2e/tests/smoke/*.spec.ts",
			"packages/bedrock/src/cli/**/*.spec.ts",
			"packages/bedrock/src/shell/*.spec.ts",
			"packages/bedrock/tests/integration/*.spec.ts",
			"packages/open-cloud/src/internal/http/fetch-client.ts",
		],
		rules: {
			"small-rules/require-async-suffix": "off",
		},
	},
	{
		name: "project/jsdoc",
		files: [GLOB_SRC],
		ignores: [GLOB_MARKDOWN_CODE],
		rules: {
			"jsdoc/require-jsdoc": [
				"warn",
				{
					contexts: [
						"TSInterfaceDeclaration",
						"TSTypeAliasDeclaration",
						"TSEnumDeclaration",
						"TSMethodSignature",
						"TSPropertySignature",
						"VariableDeclarator > ArrowFunctionExpression",
						"AssignmentExpression > ArrowFunctionExpression",
						"ExportDefaultDeclaration > ArrowFunctionExpression",
						"PropertyDefinition > ArrowFunctionExpression",
					],
					publicOnly: { ancestorsOnly: true },
					require: {
						ClassDeclaration: true,
						FunctionDeclaration: true,
						FunctionExpression: true,
						MethodDefinition: true,
					},
				},
			],
		},
	},
);
