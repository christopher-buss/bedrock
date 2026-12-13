import { fromAny } from "@total-typescript/shoehorn";

import { parseYAML } from "confbox";
import { parseJSON5 } from "confbox/json5";
import { describe, it } from "vitest";

import type { Config } from "../schema.ts";
import { serializeConfig, type SerializeConfigOptions } from "./serialize-config.ts";

const SINGLE_ENV_UNIVERSE_CONFIG: Config = {
	environments: { production: {} },
	universe: { universeId: "1234567890" },
};

function makeOptions(overrides?: Partial<SerializeConfigOptions>): SerializeConfigOptions {
	return {
		config: SINGLE_ENV_UNIVERSE_CONFIG,
		configFormat: "typescript",
		...overrides,
	};
}

describe(serializeConfig, () => {
	describe("typescript output", () => {
		it("should place the @bedrock-rbx/core/config defineConfig import at the top of the file", ({
			expect,
		}) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions());

			expect(
				source.startsWith('import { defineConfig } from "@bedrock-rbx/core/config";\n'),
			).toBeTrue();
		});

		it("should wrap the config body in defineConfig and export it as default", ({ expect }) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions());

			expect(source).toContain("export default defineConfig({");
		});

		it("should embed the universe.universeId verbatim in the rendered source", ({ expect }) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions());

			expect(source).toContain('universeId: "1234567890"');
		});

		it("should render the environment names declared in the config", ({ expect }) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions());

			expect(source).toContain("production: {}");
		});

		it("should indent the rendered body with tabs", ({ expect }) => {
			expect.assertions(2);

			const source = serializeConfig(makeOptions());

			expect(source).toContain("\n\tenvironments");
			expect(source).not.toContain("\n  environments");
		});

		it("should leave identifier-style keys unquoted", ({ expect }) => {
			expect.assertions(2);

			const source = serializeConfig(makeOptions());

			expect(source).toContain("environments:");
			expect(source).not.toContain('"environments":');
		});

		it("should quote keys that are not valid identifiers", ({ expect }) => {
			expect.assertions(2);

			const config: Config = {
				environments: { "feature-branch": {}, "production": {} },
				universe: { universeId: "1234567890" },
			};

			const source = serializeConfig(makeOptions({ config }));

			expect(source).toContain('"feature-branch":');
			expect(source).not.toContain("feature-branch:");
		});

		it("should keep string values double-quoted", ({ expect }) => {
			expect.assertions(2);

			const source = serializeConfig(makeOptions());

			expect(source).toContain('"1234567890"');
			expect(source).not.toContain("'1234567890'");
		});

		it("should render boolean values as bare literals without quotes", ({ expect }) => {
			expect.assertions(2);

			const config: Config = {
				environments: { production: {} },
				universe: {
					consoleEnabled: true,
					universeId: "1234567890",
				},
			};

			const source = serializeConfig(makeOptions({ config }));

			expect(source).toContain("consoleEnabled: true");
			expect(source).not.toContain('consoleEnabled: "true"');
		});

		it("should render non-empty array values as multi-line array literals", ({ expect }) => {
			expect.assertions(2);

			const config: Config = {
				environments: { production: {} },
				extends: ["./base.config.ts", "./shared.config.ts"],
				universe: { universeId: "1234567890" },
			};

			const source = serializeConfig(makeOptions({ config }));

			expect(source).toContain(
				'extends: [\n\t\t"./base.config.ts",\n\t\t"./shared.config.ts"\n\t]',
			);
			expect(source).not.toContain("extends: {");
		});

		it("should render empty array values as bare []", ({ expect }) => {
			expect.assertions(1);

			const config: Config = {
				environments: { production: {} },
				extends: [],
				universe: { universeId: "1234567890" },
			};

			const source = serializeConfig(makeOptions({ config }));

			expect(source).toContain("extends: []");
		});

		it("should indent objects nested inside array elements relative to the array depth", ({
			expect,
		}) => {
			expect.assertions(1);

			const config: Config = {
				environments: { production: {} },
				extends: [{ name: "base" }],
				universe: { universeId: "1234567890" },
			};

			const source = serializeConfig(makeOptions({ config }));

			expect(source).toContain('extends: [\n\t\t{\n\t\t\tname: "base"\n\t\t}\n\t]');
		});

		it("should omit keys whose value is undefined rather than emit them", ({ expect }) => {
			expect.assertions(2);

			// Config forbids a present undefined; the serializer still drops one.
			const config = fromAny<Config, unknown>({
				environments: { production: {} },
				universe: { consoleEnabled: undefined, universeId: "1234567890" },
			});

			const source = serializeConfig(makeOptions({ config }));

			expect(source).not.toContain("consoleEnabled");
			expect(source).not.toContain("undefined");
		});

		it("should round-trip the body back into the same Config when parsed as JSON5", ({
			expect,
		}) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions());
			const body = source.slice(
				source.indexOf("defineConfig(") + "defineConfig(".length,
				source.lastIndexOf(")"),
			);

			expect(parseJSON5(body)).toStrictEqual(SINGLE_ENV_UNIVERSE_CONFIG);
		});

		it("should end with a trailing newline so editors do not complain", ({ expect }) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions());

			expect(source.endsWith("\n")).toBeTrue();
		});

		it("should match the snapshot for a single-environment universe config", ({ expect }) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions());

			expect(source).toMatchInlineSnapshot(`
			  "import { defineConfig } from "@bedrock-rbx/core/config";

			  export default defineConfig({
			  	environments: {
			  		production: {}
			  	},
			  	universe: {
			  		universeId: "1234567890"
			  	}
			  });
			  "
			`);
		});
	});

	describe("yaml output", () => {
		it("should embed the universe.universeId verbatim in the rendered source", ({ expect }) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions({ configFormat: "yaml" }));

			expect(source).toContain("universeId: '1234567890'");
		});

		it("should render the environment names declared in the config", ({ expect }) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions({ configFormat: "yaml" }));

			expect(source).toContain("production:");
		});

		it("should round-trip back into the same Config when parsed as YAML", ({ expect }) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions({ configFormat: "yaml" }));

			expect(parseYAML(source)).toStrictEqual(SINGLE_ENV_UNIVERSE_CONFIG);
		});

		it("should end with a trailing newline so editors do not complain", ({ expect }) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions({ configFormat: "yaml" }));

			expect(source.endsWith("\n")).toBeTrue();
		});

		it("should omit keys whose value is undefined rather than emit null or tilde", ({
			expect,
		}) => {
			expect.assertions(3);

			// Config forbids a present undefined; the serializer still drops one.
			const configWithUndefinedFields = fromAny<Config, unknown>({
				environments: { production: {} },
				universe: {
					consoleEnabled: undefined,
					desktopEnabled: undefined,
					universeId: "1234567890",
				},
			});

			const source = serializeConfig(
				makeOptions({ config: configWithUndefinedFields, configFormat: "yaml" }),
			);

			expect(source).not.toContain("null");
			expect(source).not.toMatch(/:\s*~/);
			expect(source).not.toContain("consoleEnabled");
		});

		it("should match the snapshot for a single-environment universe config", ({ expect }) => {
			expect.assertions(1);

			const source = serializeConfig(makeOptions({ configFormat: "yaml" }));

			expect(source).toMatchInlineSnapshot(`
				"environments:
				  production: {}
				universe:
				  universeId: '1234567890'
				"
			`);
		});
	});
});
