import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

import {
	applyPatchesToText,
	classifyUnmatchedPatches,
	formatUnmatchedPatches,
} from "./apply-schema-patches.ts";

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
const LUAU_TIMEOUT_DESCRIPTION =
	'"description": "Limit for how long the script can run.\\n\\nThe task fails if the script does not complete within the\\nspecified duration.\\n\\nDefaults to 5 minutes.",\n            ';
const LUAU_TIMEOUT_UPSTREAM = `${LUAU_TIMEOUT_DESCRIPTION}"format": "duration",`;
const LUAU_TIMEOUT_PATTERN = String.raw`"pattern": "^\\d+(\\.\\d+)?s$",`;
const LUAU_TIMEOUT_PATCHED = `${LUAU_TIMEOUT_DESCRIPTION}${LUAU_TIMEOUT_PATTERN}`;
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
const ICON_PATCH = "GetGameIconResponse.imageId becomes nullable";
const QUEUE_REQUIRED_LINE = `${QUEUE_REQUIRED_PATCH} (schema MemoryStoreQueueItem)`;
const QUEUE_PATH_LINE = `${QUEUE_PATH_PATCH} (schema MemoryStoreQueueItem)`;
const ICON_LINE = `${ICON_PATCH} (schema Roblox.GameInternationalization.Api.GetGameIconResponse)`;
const AWARDER_LINE = `${AWARDER_PATCH} (schema ${AWARDER_SCHEMA})`;
const BADGE_PAGE_LINE = `${BADGE_PAGE_PATCH} (schema ${BADGE_PAGE_SCHEMA})`;
const PUBLISH_LINE = `${PUBLISH_PATCH} (schema CreatePlaceVersionOperationResponse)`;
const PLACE_MODEL_LINE = `${PLACE_MODEL_PATCH} (schema Roblox.Api.Develop.Models.IPlaceModel)`;
const PLACE_PAGE_LINE = `${PLACE_PAGE_PATCH} (schema ${PLACE_PAGE_SCHEMA})`;
const LUAU_TIMEOUT_LINE =
	"LuauExecutionSessionTask.timeout takes the protobuf duration pattern (schema LuauExecutionSessionTask)";
const ALL_PATCHES = [
	QUEUE_REQUIRED_LINE,
	QUEUE_PATH_LINE,
	ICON_LINE,
	AWARDER_LINE,
	BADGE_PAGE_LINE,
	PUBLISH_LINE,
	PLACE_MODEL_LINE,
	PLACE_PAGE_LINE,
	LUAU_TIMEOUT_LINE,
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
			fixed: ALL_PATCHES.filter((line) => line !== QUEUE_PATH_LINE),
			reshaped: [],
		});
	});

	it("should report a patch as fixed when upstream ships the fix where the regex does not look", ({
		expect,
	}) => {
		expect.assertions(1);

		expect(classifyUnmatchedPatches(readQueuePathFixedUpstream()).fixed).toContain(
			QUEUE_PATH_LINE,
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

		expect(classifyUnmatchedPatches(reshaped).reshaped).toStrictEqual([PUBLISH_LINE]);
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
		{ description: QUEUE_REQUIRED_LINE, path: ["MemoryStoreQueueItem", "required"] },
		{
			description: QUEUE_REQUIRED_LINE,
			path: ["MemoryStoreQueueItem", "required"],
			value: ["path"],
		},
		{
			description: QUEUE_PATH_LINE,
			path: ["MemoryStoreQueueItem", "properties", "path", "readOnly"],
		},
		{
			description: ICON_LINE,
			path: [
				"Roblox.GameInternationalization.Api.GetGameIconResponse",
				"properties",
				"imageId",
				"nullable",
			],
		},
		{
			description: AWARDER_LINE,
			path: [AWARDER_SCHEMA, "properties", "type", "enum"],
			value: [1],
		},
		{
			description: AWARDER_LINE,
			path: [AWARDER_SCHEMA, "properties", "type", "type"],
			value: "integer",
		},
		{
			description: BADGE_PAGE_LINE,
			path: [BADGE_PAGE_SCHEMA, "properties", "previousPageCursor", "nullable"],
		},
		{
			description: BADGE_PAGE_LINE,
			path: [BADGE_PAGE_SCHEMA, "properties", "nextPageCursor", "nullable"],
		},
		{ description: PUBLISH_LINE, path: ["CreatePlaceVersionOperationResponse", "required"] },
		{
			description: PLACE_MODEL_LINE,
			path: ["Roblox.Api.Develop.Models.IPlaceModel", "properties", "name"],
		},
		{
			description: PLACE_MODEL_LINE,
			path: ["Roblox.Api.Develop.Models.IPlaceModel", "required"],
			value: ["id", "universeId", "name"],
		},
		{
			description: PLACE_MODEL_LINE,
			path: ["Roblox.Api.Develop.Models.IPlaceModel", "properties", "name", "type"],
			value: "integer",
		},
		{
			description: PLACE_MODEL_LINE,
			path: ["Roblox.Api.Develop.Models.IPlaceModel", "properties", "id", "format"],
			value: "int32",
		},
		{
			description: PLACE_PAGE_LINE,
			path: [PLACE_PAGE_SCHEMA, "properties", "previousPageCursor", "nullable"],
		},
		{
			description: PLACE_PAGE_LINE,
			path: [PLACE_PAGE_SCHEMA, "properties", "nextPageCursor", "nullable"],
		},
		{
			description: LUAU_TIMEOUT_LINE,
			path: ["LuauExecutionSessionTask", "properties", "timeout", "format"],
			value: "duration",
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

describe(formatUnmatchedPatches, () => {
	const heading =
		"apply-schema-patches: pre-patch shape no longer present in fresh upstream. Check the upstream diff for each named schema before removing a patch.";
	const fixedHeading = "Fixed upstream (drift gone; remove the PATCHES entry):";
	const reshapedHeading =
		"Reshaped upstream (drift still present or schema missing; update find and appliedMarker):";

	it("should produce no message when no patch is unmatched", ({ expect }) => {
		expect.assertions(1);

		expect(formatUnmatchedPatches({ fixed: [], reshaped: [] })).toBeUndefined();
	});

	it.for([
		{
			name: "fixed",
			expected: [heading, fixedHeading, "  - a", "  - b"],
			unmatched: { fixed: ["a", "b"], reshaped: [] },
		},
		{
			name: "reshaped",
			expected: [heading, reshapedHeading, "  - c"],
			unmatched: { fixed: [], reshaped: ["c"] },
		},
		{
			name: "fixed and reshaped",
			expected: [heading, fixedHeading, "  - a", reshapedHeading, "  - c"],
			unmatched: { fixed: ["a"], reshaped: ["c"] },
		},
	])("should list $name patches under their headings", ({ expected, unmatched }, { expect }) => {
		expect.assertions(1);

		expect(formatUnmatchedPatches(unmatched)).toBe(expected.join("\n"));
	});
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

		expect(applyPatchesToText(text)).toStrictEqual({ already: 9, applied: 0, text });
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

		expect(applyPatchesToText(reverted)).toStrictEqual({ already: 7, applied: 2, text });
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

		expect(applyPatchesToText(reverted)).toStrictEqual({ already: 7, applied: 2, text });
	});

	it("should re-apply the reverted badge page cursor patch byte-for-byte", ({ expect }) => {
		expect.assertions(2);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8");
		const reverted = text.replace(
			'"Roblox.Web.WebAPI.Models.ApiPageResponse_Roblox.Badges.Api.BadgeResponse_": {\n        "type": "object",\n        "properties": {\n          "previousPageCursor": {\n            "type": "string",\n            "nullable": true\n          },\n          "nextPageCursor": {\n            "type": "string",\n            "nullable": true\n          },',
			'"Roblox.Web.WebAPI.Models.ApiPageResponse_Roblox.Badges.Api.BadgeResponse_": {\n        "type": "object",\n        "properties": {\n          "previousPageCursor": {\n            "type": "string"\n          },\n          "nextPageCursor": {\n            "type": "string"\n          },',
		);

		expect(reverted).not.toBe(text);
		expect(applyPatchesToText(reverted)).toStrictEqual({ already: 8, applied: 1, text });
	});

	it("should re-apply the reverted publish versionNumber required patch byte-for-byte", ({
		expect,
	}) => {
		expect.assertions(3);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8");
		const reverted = text.replace(PUBLISH_SCHEMA_PATCHED, () => PUBLISH_SCHEMA_UPSTREAM);

		expect(reverted).not.toBe(text);
		expect(classifyUnmatchedPatches(reverted)).toStrictEqual({
			fixed: ALL_PATCHES.filter((line) => line !== PUBLISH_LINE),
			reshaped: [],
		});
		expect(applyPatchesToText(reverted)).toStrictEqual({ already: 8, applied: 1, text });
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

		expect(applyPatchesToText(reverted)).toStrictEqual({ already: 7, applied: 2, text });
	});

	it("should re-apply the reverted luau task timeout patch byte-for-byte", ({ expect }) => {
		expect.assertions(2);

		const text = readFileSync(VENDOR_SPEC_PATH, "utf8");
		const reverted = text.replace(LUAU_TIMEOUT_PATCHED, () => LUAU_TIMEOUT_UPSTREAM);

		expect(reverted).not.toBe(text);
		expect(applyPatchesToText(reverted)).toStrictEqual({ already: 8, applied: 1, text });
	});

	it("should change only the timeout format line inside LuauExecutionSessionTask", ({
		expect,
	}) => {
		expect.assertions(2);

		const reverted = readFileSync(VENDOR_SPEC_PATH, "utf8").replace(
			LUAU_TIMEOUT_PATCHED,
			() => LUAU_TIMEOUT_UPSTREAM,
		);
		const before = reverted.split("\n");
		const after = applyPatchesToText(reverted).text.split("\n");
		const changed = before
			.map((line, index) => {
				return { after: after[index], before: line, index };
			})
			.filter((pair) => pair.after !== pair.before);
		const schemaStart = before.findIndex((line) => {
			return line.includes('"LuauExecutionSessionTask": {');
		});
		const schemaEnd = before.slice(schemaStart + 1).findIndex((line) => /^ {6}"/.test(line));
		const schemaLines = after.slice(schemaStart, schemaStart + 1 + schemaEnd);

		expect(changed.map((pair) => pair.after)).toStrictEqual([
			`            ${LUAU_TIMEOUT_PATTERN}`,
		]);
		expect(schemaLines).toContain(changed[0]!.after);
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
