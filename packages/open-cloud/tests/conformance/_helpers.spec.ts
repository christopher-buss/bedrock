import { assert, describe, it } from "vitest";

import { isRecord } from "#src/internal/utils/is-record";
import {
	forbidReadOnlyProperties,
	getAjv,
	getOpenApiDocument,
	listDeprecatedMultipartFields,
	listDeprecatedPropertyNames,
} from "./_helpers.ts";

const DEVELOPER_PRODUCT_ROUTE =
	"/developer-products/v2/universes/{universeId}/developer-products/{productId}";

/**
 * Returns one field of the developer-product PATCH multipart body, as
 * stored in the cached vendored document, so a test can change it in
 * place.
 *
 * @param name - Wire name of the field in the multipart body.
 * @returns The field's schema node.
 */
function developerProductPatchField(name: string): Record<string, unknown> {
	let node: unknown = getOpenApiDocument();
	for (const key of [
		"paths",
		DEVELOPER_PRODUCT_ROUTE,
		"patch",
		"requestBody",
		"content",
		"multipart/form-data",
		"schema",
		"properties",
		name,
	]) {
		assert(isRecord(node), `no node above ${key}`);
		node = node[key];
	}

	assert(isRecord(node), `no multipart field ${name}`);
	return node;
}

describe(listDeprecatedPropertyNames, () => {
	it("should list deprecated component properties without including active fields", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(listDeprecatedPropertyNames("Audio")).toStrictEqual(["audioType"]);
	});
});

describe(listDeprecatedMultipartFields, () => {
	it("should list deprecated properties on the selected multipart operation", ({
		expect,
		onTestFinished,
	}) => {
		// No multipart body in the vendored spec marks a field deprecated,
		// so flag one in the cached document for this test only.
		expect.assertions(1);

		const field = developerProductPatchField("description");
		field["deprecated"] = true;
		onTestFinished(() => {
			delete field["deprecated"];
		});

		expect(listDeprecatedMultipartFields(DEVELOPER_PRODUCT_ROUTE, "patch")).toStrictEqual([
			"description",
		]);
	});

	it("should list no fields for a multipart operation whose deprecated fields upstream removed", ({
		expect,
	}) => {
		// Upstream dropped the deprecated `isRegionalPricingEnabled` and
		// `storePageEnabled` fields from this body, and no multipart body
		// in the spec marks a field deprecated any more.
		expect.assertions(1);

		expect(listDeprecatedMultipartFields(DEVELOPER_PRODUCT_ROUTE, "patch")).toStrictEqual([]);
	});
});

describe(forbidReadOnlyProperties, () => {
	it("should replace a readOnly property's schema with a never-match schema", ({ expect }) => {
		expect.assertions(1);

		expect(
			forbidReadOnlyProperties({
				properties: {
					id: { readOnly: true, type: "string" },
					name: { type: "string" },
				},
				type: "object",
			}),
		).toStrictEqual({
			properties: {
				id: { not: {} },
				name: { type: "string" },
			},
			type: "object",
		});
	});

	it("should also drop the readOnly property from required", ({ expect }) => {
		expect.assertions(1);

		expect(
			forbidReadOnlyProperties({
				properties: {
					id: { readOnly: true, type: "string" },
					name: { type: "string" },
				},
				required: ["id", "name"],
				type: "object",
			}),
		).toStrictEqual({
			properties: {
				id: { not: {} },
				name: { type: "string" },
			},
			required: ["name"],
			type: "object",
		});
	});

	it("should leave non-readOnly properties unchanged", ({ expect }) => {
		expect.assertions(1);

		expect(
			forbidReadOnlyProperties({
				properties: { name: { type: "string" } },
				type: "object",
			}),
		).toStrictEqual({
			properties: { name: { type: "string" } },
			type: "object",
		});
	});

	it("should recurse into nested schemas", ({ expect }) => {
		expect.assertions(1);

		expect(
			forbidReadOnlyProperties({
				properties: {
					child: {
						properties: {
							id: { readOnly: true, type: "string" },
						},
						type: "object",
					},
				},
				type: "object",
			}),
		).toStrictEqual({
			properties: {
				child: {
					properties: {
						id: { not: {} },
					},
					type: "object",
				},
			},
			type: "object",
		});
	});

	it("should return primitives unchanged", ({ expect }) => {
		expect.assertions(2);

		expect(forbidReadOnlyProperties("hello")).toBe("hello");
		expect(forbidReadOnlyProperties(42)).toBe(42);
	});
});

describe(getAjv, () => {
	it("should reject a request body that includes a readOnly Universe field", ({ expect }) => {
		expect.assertions(2);

		const validator = getAjv("request").getSchema(
			"roblox-openapi#/components/schemas/OpenCloudUniversesService.Universe",
		);

		expect(validator).toBeFunction();

		const isValid = validator!({ displayName: "Renamed" });

		expect(isValid).toBeFalse();
	});
});
