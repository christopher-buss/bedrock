import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

import { applyPatchesToText, classifyUnmatchedPatches } from "./apply-schema-patches.ts";

const VENDOR_SPEC_PATH = fileURLToPath(new URL("../vendor/roblox-openapi.json", import.meta.url));
const PUBLISH_SCHEMA_UPSTREAM =
	'"CreatePlaceVersionOperationResponse": {\n        "type": "object",\n        "properties": {\n          "versionNumber": {\n            "type": "integer",\n            "description": "The version number of the saved or published place.",\n            "format": "int32",\n            "example": 7\n          }\n        },';
const PUBLISH_SCHEMA_PATCHED = `${PUBLISH_SCHEMA_UPSTREAM}\n        "required": ["versionNumber"],`;
const QUEUE_REQUIRED_UPSTREAM = '"MemoryStoreQueueItem": {\n        "type": "object",';
const QUEUE_REQUIRED_PATCHED = `${QUEUE_REQUIRED_UPSTREAM}\n        "required": ["data"],`;
const QUEUE_PATH_UPSTREAM = '{memory_store_queue_item_id}`",\n            "nullable": true,';
const QUEUE_PATH_PATCHED = `${QUEUE_PATH_UPSTREAM}\n            "readOnly": true,`;
const QUEUE_PATH_EXAMPLE =
	'"example": "cloud/v2/universes/123/memory-store/queues/some-memory-store-queue-id/items/some-memory-store-queue-item-id"';
const QUEUE_PATH_EXAMPLE_READ_ONLY = `${QUEUE_PATH_EXAMPLE},\n            "readOnly": true`;
const BADGE_PAGE_PATCH = "Badges page response cursors become nullable";
const PUBLISH_PATCH = "CreatePlaceVersionOperationResponse.required gains 'versionNumber'";
const PUBLISH_PATCH_ERROR = `failed to apply patch: ${PUBLISH_PATCH}`;

/**
 * Returns the vendored spec as if upstream had fixed the queue path
 * drift by appending `readOnly` after the field's example. The patch's
 * pre-patch regex still matches this text.
 *
 * @returns The modified spec text.
 */
function readQueuePathFixedUpstream(): string {
	return readFileSync(VENDOR_SPEC_PATH, "utf8")
		.replace(QUEUE_PATH_PATCHED, () => QUEUE_PATH_UPSTREAM)
		.replace(QUEUE_PATH_EXAMPLE, () => QUEUE_PATH_EXAMPLE_READ_ONLY);
}

const QUEUE_REQUIRED_PATCH = "MemoryStoreQueueItem.required gains 'data'";
const QUEUE_PATH_PATCH = "MemoryStoreQueueItem.properties.path becomes readOnly";
const AWARDER_PATCH = "BadgeAwarder type becomes the string enum Place";
const PLACE_MODEL_PATCH = "IPlaceModel gains id, universeId, name and description";
const PLACE_PAGE_PATCH = "IPlaceModel page cursors become nullable";
const BADGE_PAGE_SCHEMA =
	"Roblox.Web.WebAPI.Models.ApiPageResponse_Roblox.Badges.Api.BadgeResponse_";
const PLACE_PAGE_SCHEMA =
	"Roblox.Web.WebAPI.Models.ApiPageResponse_Roblox.Api.Develop.Models.IPlaceModel_";
const AWARDER_SCHEMA =
	"Roblox.Web.Responses.RelatedEntityTypeResponse_Roblox.Platform.Badges.BadgeAwarderType_";
const ALL_PATCHES = [
	QUEUE_REQUIRED_PATCH,
	QUEUE_PATH_PATCH,
	"GetGameIconResponse.imageId becomes nullable",
	AWARDER_PATCH,
	BADGE_PAGE_PATCH,
	PUBLISH_PATCH,
	PLACE_MODEL_PATCH,
	PLACE_PAGE_PATCH,
];

interface DriftCase {
	readonly description: string;
	readonly path: ReadonlyArray<string>;
	readonly value?: JSONValue;
}

/**
 * Re-serializes the vendored spec with one schema value replaced (or
 * removed when `value` is absent). The reformat makes every `find`
 * regex miss, so each patch's classification rests on its semantic
 * check alone.
 *
 * @param path - Keys under `components.schemas` down to the value.
 * @param value - Replacement value; omitted to delete the key.
 * @returns The reformatted spec text.
 */
function reformatWith(path: ReadonlyArray<string>, value?: JSONValue): string {
	const spec = JSON.parse(readFileSync(VENDOR_SPEC_PATH, "utf8"));
	const keys = ["components", "schemas", ...path];
	const parent = keys.slice(0, -1).reduce<unknown>((node, key) => {
		return typeof node === "object" && node !== null ? Reflect.get(node, key) : undefined;
	}, spec);
	assert(typeof parent === "object" && parent !== null);
	const last = keys.at(-1) ?? "";
	if (value === undefined) {
		Reflect.deleteProperty(parent, last);
	} else {
		Reflect.set(parent, last, value);
	}

	return JSON.stringify(spec, undefined, "\t");
}

describe(classifyUnmatchedPatches, () => {
	it("should reject input that is not JSON", ({ expect }) => {
		expect.assertions(1);

		expect(() => classifyUnmatchedPatches("")).toThrow(SyntaxError);
	});

	it("should report every patch as fixed on the post-patch vendored spec", ({ expect }) => {
		expect.assertions(1);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8");

		expect(classifyUnmatchedPatches(text)).toStrictEqual({ fixed: ALL_PATCHES, reshaped: [] });
	});

	it("should not report a patch whose pre-patch shape is present in the input", ({ expect }) => {
		expect.assertions(1);

		const reverted = readFileSync(VENDOR_SPEC_PATH, "utf8").replace(
			QUEUE_PATH_PATCHED,
			() => QUEUE_PATH_UPSTREAM,
		);

		expect(classifyUnmatchedPatches(reverted)).toStrictEqual({
			fixed: ALL_PATCHES.filter((description) => description !== QUEUE_PATH_PATCH),
			reshaped: [],
		});
	});

	it("should report a patch as fixed when upstream ships the fix where the regex does not look", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(classifyUnmatchedPatches(readQueuePathFixedUpstream()).fixed).toContain(
			QUEUE_PATH_PATCH,
		);
	});

	it("should report a patch as reshaped when upstream reshapes the schema but keeps the drift", ({
		expect,
	}) => {
		expect.assertions(1);

		const reshaped = readFileSync(VENDOR_SPEC_PATH, "utf8").replace(
			PUBLISH_SCHEMA_PATCHED,
			() => {
				return PUBLISH_SCHEMA_UPSTREAM.replace(
					'"example": 7',
					'"example": 7,\n            "minimum": 1',
				);
			},
		);

		expect(classifyUnmatchedPatches(reshaped).reshaped).toStrictEqual([PUBLISH_PATCH]);
	});

	it("should report a patch as reshaped and name the schema when the schema is gone", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(
			classifyUnmatchedPatches(reformatWith(["CreatePlaceVersionOperationResponse"]))
				.reshaped,
		).toStrictEqual([
			`${PUBLISH_PATCH} (schema CreatePlaceVersionOperationResponse not found upstream)`,
		]);
	});

	it.for<DriftCase>([
		{ description: QUEUE_REQUIRED_PATCH, path: ["MemoryStoreQueueItem", "required"] },
		{
			description: QUEUE_REQUIRED_PATCH,
			path: ["MemoryStoreQueueItem", "required"],
			value: ["path"],
		},
		{
			description: QUEUE_PATH_PATCH,
			path: ["MemoryStoreQueueItem", "properties", "path", "readOnly"],
		},
		{
			description: "GetGameIconResponse.imageId becomes nullable",
			path: [
				"Roblox.GameInternationalization.Api.GetGameIconResponse",
				"properties",
				"imageId",
				"nullable",
			],
		},
		{
			description: AWARDER_PATCH,
			path: [AWARDER_SCHEMA, "properties", "type", "enum"],
			value: [1],
		},
		{
			description: AWARDER_PATCH,
			path: [AWARDER_SCHEMA, "properties", "type", "type"],
			value: "integer",
		},
		{
			description: BADGE_PAGE_PATCH,
			path: [BADGE_PAGE_SCHEMA, "properties", "previousPageCursor", "nullable"],
		},
		{
			description: BADGE_PAGE_PATCH,
			path: [BADGE_PAGE_SCHEMA, "properties", "nextPageCursor", "nullable"],
		},
		{ description: PUBLISH_PATCH, path: ["CreatePlaceVersionOperationResponse", "required"] },
		{
			description: PLACE_MODEL_PATCH,
			path: ["Roblox.Api.Develop.Models.IPlaceModel", "properties", "name"],
		},
		{
			description: PLACE_MODEL_PATCH,
			path: ["Roblox.Api.Develop.Models.IPlaceModel", "required"],
			value: ["id", "universeId", "name"],
		},
		{
			description: PLACE_PAGE_PATCH,
			path: [PLACE_PAGE_SCHEMA, "properties", "previousPageCursor", "nullable"],
		},
		{
			description: PLACE_PAGE_PATCH,
			path: [PLACE_PAGE_SCHEMA, "properties", "nextPageCursor", "nullable"],
		},
	])(
		"should report $description as reshaped when $path still has the drift",
		({ description, path, value }, { expect }) => {
			expect.assertions(1);

			expect(classifyUnmatchedPatches(reformatWith(path, value))).toStrictEqual({
				fixed: ALL_PATCHES.filter((patch) => patch !== description),
				reshaped: [description],
			});
		},
	);
});

describe(applyPatchesToText, () => {
	it("should reject a patch that would write a key the object already has", ({ expect }) => {
		expect.assertions(1);

		expect(() => applyPatchesToText(readQueuePathFixedUpstream())).toThrow(
			"failed to apply patch: MemoryStoreQueueItem.properties.path becomes readOnly (duplicate key; upstream may already ship the fix)",
		);
	});

	it("should report every patch as already applied on the post-patch vendored spec", ({
		expect,
	}) => {
		expect.assertions(1);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8");

		expect(applyPatchesToText(text)).toStrictEqual({ already: 8, applied: 0, text });
	});

	it("should re-apply reverted patches and reproduce the committed spec byte-for-byte", ({
		expect,
	}) => {
		// Reverts both queue patches and checks the apply pass restores the
		// committed post-patch state exactly. Both payloads wrap `$1`/`$2`
		// group references, so a byte-for-byte round-trip proves the
		// references expand instead of landing as literal `$n` tokens. That
		// pins the 2026-08 regression where a function replacer
		// (`() => patch.replace`) inserted the payload verbatim, corrupted
		// the queue schema on the first patch, and broke every subsequent
		// patch in the weekly refresh flow.
		expect.assertions(1);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8");
		const reverted = text
			.replace(QUEUE_REQUIRED_PATCHED, () => QUEUE_REQUIRED_UPSTREAM)
			.replace(QUEUE_PATH_PATCHED, () => QUEUE_PATH_UPSTREAM);

		expect(applyPatchesToText(reverted)).toStrictEqual({ already: 6, applied: 2, text });
	});

	it("should re-apply the reverted game-icon and badge awarder patches byte-for-byte", ({
		expect,
	}) => {
		expect.assertions(1);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8");
		const reverted = text
			.replace(
				'GetGameIconResponse": {\n        "type": "object",\n        "properties": {\n          "imageId": {\n            "type": "string",\n            "nullable": true',
				'GetGameIconResponse": {\n        "type": "object",\n        "properties": {\n          "imageId": {\n            "type": "string"',
			)
			.replace(
				'          "type": {\n            "enum": ["Place"],\n            "type": "string"',
				'          "type": {\n            "format": "int32",\n            "description": " [\'Place\' = 1]",\n            "enum": [1],\n            "type": "integer"',
			);

		expect(applyPatchesToText(reverted)).toStrictEqual({ already: 6, applied: 2, text });
	});

	it("should re-apply the reverted badge page cursor patch byte-for-byte", ({ expect }) => {
		expect.assertions(2);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8");
		const reverted = text.replace(
			'"Roblox.Web.WebAPI.Models.ApiPageResponse_Roblox.Badges.Api.BadgeResponse_": {\n        "type": "object",\n        "properties": {\n          "previousPageCursor": {\n            "type": "string",\n            "nullable": true\n          },\n          "nextPageCursor": {\n            "type": "string",\n            "nullable": true\n          },',
			'"Roblox.Web.WebAPI.Models.ApiPageResponse_Roblox.Badges.Api.BadgeResponse_": {\n        "type": "object",\n        "properties": {\n          "previousPageCursor": {\n            "type": "string"\n          },\n          "nextPageCursor": {\n            "type": "string"\n          },',
		);

		expect(reverted).not.toBe(text);
		expect(applyPatchesToText(reverted)).toStrictEqual({ already: 7, applied: 1, text });
	});

	it("should re-apply the reverted publish versionNumber required patch byte-for-byte", ({
		expect,
	}) => {
		expect.assertions(4);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8");
		const reverted = text.replace(PUBLISH_SCHEMA_PATCHED, () => PUBLISH_SCHEMA_UPSTREAM);

		expect(reverted).not.toBe(text);
		expect(classifyUnmatchedPatches(reverted).reshaped).not.toContain(PUBLISH_PATCH);
		expect(classifyUnmatchedPatches(reverted).fixed).not.toContain(PUBLISH_PATCH);
		expect(applyPatchesToText(reverted)).toStrictEqual({ already: 7, applied: 1, text });
	});

	it("should re-apply the reverted develop places list patches byte-for-byte", ({ expect }) => {
		expect.assertions(1);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8");
		const reverted = text
			.replace(
				'"type": "object",\n        "properties": {\n          "id": {\n            "format": "int64",\n            "type": "integer"\n          },\n          "universeId": {\n            "format": "int64",\n            "type": "integer"\n          },\n          "name": {\n            "type": "string"\n          },\n          "description": {\n            "type": "string"\n          }\n        },\n        "required": ["id", "universeId", "name", "description"],\n',
				'"type": "object",\n',
			)
			.replace(
				'IPlaceModel_": {\n        "type": "object",\n        "properties": {\n          "previousPageCursor": {\n            "type": "string",\n            "nullable": true\n          },\n          "nextPageCursor": {\n            "type": "string",\n            "nullable": true\n',
				'IPlaceModel_": {\n        "type": "object",\n        "properties": {\n          "previousPageCursor": {\n            "type": "string"\n          },\n          "nextPageCursor": {\n            "type": "string"\n',
			);

		expect(applyPatchesToText(reverted)).toStrictEqual({ already: 6, applied: 2, text });
	});

	it("should reject an unexpected publish versionNumber type instead of adding required", ({
		expect,
	}) => {
		expect.assertions(1);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8").replace(PUBLISH_SCHEMA_PATCHED, () => {
			return PUBLISH_SCHEMA_UPSTREAM.replace('"type": "integer"', '"type": "string"');
		});

		expect(() => applyPatchesToText(text)).toThrow(PUBLISH_PATCH_ERROR);
	});

	it("should not add required to a schema with the same shape under another name", ({
		expect,
	}) => {
		expect.assertions(1);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8").replace(PUBLISH_SCHEMA_PATCHED, () => {
			return PUBLISH_SCHEMA_UPSTREAM.replace(
				"CreatePlaceVersionOperationResponse",
				"OtherOperationResponse",
			);
		});

		expect(() => applyPatchesToText(text)).toThrow(PUBLISH_PATCH_ERROR);
	});

	it("should throw when a patch matches neither its pre-patch shape nor its applied marker", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(() => applyPatchesToText("")).toThrow(
			"failed to apply patch: MemoryStoreQueueItem.required gains 'data'",
		);
	});
});
