import { readFile, writeFile } from "node:fs/promises";

// Applies known drift corrections to `vendor/roblox-openapi.json` after a
// fresh upstream pull. Each patch addresses a confirmed divergence between
// Roblox's published schema and the live API at `apis.roblox.com`. The
// patches are idempotent: each one is a no-op when its target shape is
// already present, so callers may invoke this after every refresh without
// checking intermediate state. See `vendor/README.md` ("Local drift
// patches") for the rationale and verification dates.
//
// String-surgery is preferred over `JSON.parse` + `JSON.stringify` so the
// upstream formatting (compact short arrays, key ordering, whitespace)
// survives the patch step. Diffs against the previous pinned commit show
// only the patched fields, not a whole-file reformat.

const SPEC_PATH = "vendor/roblox-openapi.json";

/** Patches flagged by {@link classifyUnmatchedPatches}, by cause. */
export interface UnmatchedPatches {
	/** Upstream no longer has the drift: remove these patches. */
	readonly fixed: ReadonlyArray<string>;
	/**
	 * The drift is still present, or its schema is gone, but the regex
	 * no longer finds it: update `find` and `appliedMarker`.
	 */
	readonly reshaped: ReadonlyArray<string>;
}

type JSONObject = Readonly<Record<string, JSONValue>>;

interface Patch {
	/** Marker that the patched output produces; idempotency check. */
	readonly appliedMarker: string;
	readonly description: string;
	readonly find: RegExp;
	/** Whether the drift is still present on the named upstream schema. */
	readonly isDriftPresent: (schema: JSONObject) => boolean;
	readonly replace: string;
	/** Key of the patched schema under `components.schemas`. */
	readonly schema: string;
}

interface ResolvedPatch {
	readonly patch: Patch;
	/** Upstream value under `components.schemas` at the patch's key. */
	readonly schema: JSONValue | undefined;
}

const PLACE_MODEL_FIELDS: ReadonlyArray<{
	readonly format?: string;
	readonly key: string;
	readonly type: string;
}> = [
	{ key: "id", format: "int64", type: "integer" },
	{ key: "universeId", format: "int64", type: "integer" },
	{ key: "name", type: "string" },
	{ key: "description", type: "string" },
];

const LUAU_TIMEOUT_PATTERN = '"pattern": "^\\\\d+(\\\\.\\\\d+)?s$",';

const PATCHES: ReadonlyArray<Patch> = [
	{
		// The server returns 400 INVALID_ARGUMENT when `data` is absent or
		// null; upstream marks every queue item field optional.
		appliedMarker:
			'"MemoryStoreQueueItem": {\n        "type": "object",\n        "required": ["data"],',
		description: "MemoryStoreQueueItem.required gains 'data'",
		find: /("MemoryStoreQueueItem": \{\n {8}"type": "object",)(\n {8}"properties": \{)/,
		isDriftPresent: (schema) => !includes(at(schema, "required"), "data"),
		replace: '$1\n        "required": ["data"],$2',
		schema: "MemoryStoreQueueItem",
	},
	{
		// The server generates the path and ignores a client-supplied one.
		// The negative lookahead keeps the gap inside this schema.
		appliedMarker:
			'{memory_store_queue_item_id}`",\n            "nullable": true,\n            "readOnly": true,',
		description: "MemoryStoreQueueItem.properties.path becomes readOnly",
		find: /("MemoryStoreQueueItem": \{(?:(?!\n {6}")[\s\S])*?\{memory_store_queue_item_id\}`",\n {12}"nullable": true,)(\n {12}"example":)/,
		isDriftPresent: (schema) => at(schema, "properties", "path", "readOnly") !== true,
		replace: '$1\n            "readOnly": true,$2',
		schema: "MemoryStoreQueueItem",
	},
	{
		// The list response sends `"imageId": null` for a locale still on
		// the default icon; the schema types the field as a plain string.
		appliedMarker:
			'"Roblox.GameInternationalization.Api.GetGameIconResponse": {\n        "type": "object",\n        "properties": {\n          "imageId": {\n            "type": "string",\n            "nullable": true',
		description: "GetGameIconResponse.imageId becomes nullable",
		find: /("Roblox\.GameInternationalization\.Api\.GetGameIconResponse": \{\n {8}"type": "object",\n {8}"properties": \{\n {10}"imageId": \{\n {12}"type": "string")(\n {10}\})/,
		isDriftPresent: (schema) => at(schema, "properties", "imageId", "nullable") !== true,
		replace: '$1,\n            "nullable": true$2',
		schema: "Roblox.GameInternationalization.Api.GetGameIconResponse",
	},
	{
		// The badge create response sends the awarder kind as the string
		// `"Place"`; the schema types it as the integer enum `[1]`.
		appliedMarker:
			'"Roblox.Web.Responses.RelatedEntityTypeResponse_Roblox.Platform.Badges.BadgeAwarderType_": {\n        "type": "object",\n        "properties": {\n          "id": {\n            "format": "int64",\n            "type": "integer"\n          },\n          "type": {\n            "enum": ["Place"],\n            "type": "string"\n          },',
		description: "BadgeAwarder type becomes the string enum Place",
		find: /("Roblox\.Web\.Responses\.RelatedEntityTypeResponse_Roblox\.Platform\.Badges\.BadgeAwarderType_": \{\n {8}"type": "object",\n {8}"properties": \{\n {10}"id": \{\n {12}"format": "int64",\n {12}"type": "integer"\n {10}\},\n {10}"type": \{\n)( {12})"format": "int32",\n {12}"description": " \['Place' = 1\]",\n {12}"enum": \[1\],\n {12}"type": "integer"/,
		isDriftPresent: (schema) => {
			return (
				at(schema, "properties", "type", "type") !== "string" ||
				JSON.stringify(at(schema, "properties", "type", "enum")) !== '["Place"]'
			);
		},
		replace: '$1$2"enum": ["Place"],\n$2"type": "string"',
		schema: "Roblox.Web.Responses.RelatedEntityTypeResponse_Roblox.Platform.Badges.BadgeAwarderType_",
	},
	{
		// The badge list sends `null` for both cursors at the ends of the
		// list; the schema types them as plain strings.
		appliedMarker:
			'"Roblox.Web.WebAPI.Models.ApiPageResponse_Roblox.Badges.Api.BadgeResponse_": {\n        "type": "object",\n        "properties": {\n          "previousPageCursor": {\n            "type": "string",\n            "nullable": true\n          },\n          "nextPageCursor": {\n            "type": "string",\n            "nullable": true\n          },',
		description: "Badges page response cursors become nullable",
		find: /("Roblox\.Web\.WebAPI\.Models\.ApiPageResponse_Roblox\.Badges\.Api\.BadgeResponse_": \{\n {8}"type": "object",\n {8}"properties": \{\n {10}"previousPageCursor": \{\n {12}"type": "string")(\n {10}\},\n {10}"nextPageCursor": \{\n {12}"type": "string")(\n {10}\},)/,
		isDriftPresent: hasNonNullableCursor,
		replace: '$1,\n            "nullable": true$2,\n            "nullable": true$3',
		schema: "Roblox.Web.WebAPI.Models.ApiPageResponse_Roblox.Badges.Api.BadgeResponse_",
	},
	{
		// The captured publish 200 always carries versionNumber; upstream
		// declares the property but does not mark it required.
		appliedMarker:
			'"CreatePlaceVersionOperationResponse": {\n        "type": "object",\n        "properties": {\n          "versionNumber": {\n            "type": "integer",\n            "description": "The version number of the saved or published place.",\n            "format": "int32",\n            "example": 7\n          }\n        },\n        "required": ["versionNumber"],',
		description: "CreatePlaceVersionOperationResponse.required gains 'versionNumber'",
		find: /("CreatePlaceVersionOperationResponse": \{\n {8}"type": "object",\n {8}"properties": \{\n {10}"versionNumber": \{\n {12}"type": "integer",\n {12}"description": "The version number of the saved or published place\.",\n {12}"format": "int32",\n {12}"example": 7\n {10}\}\n {8}\},)(\n {8}"additionalProperties": false)/,
		isDriftPresent: (schema) => !includes(at(schema, "required"), "versionNumber"),
		replace: '$1\n        "required": ["versionNumber"],$2',
		schema: "CreatePlaceVersionOperationResponse",
	},
	{
		// The develop places list sends id, universeId, name and description
		// on every item; upstream declares an empty object that forbids
		// additional properties.
		appliedMarker:
			'"Roblox.Api.Develop.Models.IPlaceModel": {\n        "description": "A model containing information about a place",\n        "type": "object",\n        "properties": {',
		description: "IPlaceModel gains id, universeId, name and description",
		find: /("Roblox\.Api\.Develop\.Models\.IPlaceModel": \{\n {8}"description": "A model containing information about a place",\n {8}"type": "object",)(\n {8}"additionalProperties": false)/,
		isDriftPresent: lacksPlaceModelFields,
		replace:
			'$1\n        "properties": {\n          "id": {\n            "format": "int64",\n            "type": "integer"\n          },\n          "universeId": {\n            "format": "int64",\n            "type": "integer"\n          },\n          "name": {\n            "type": "string"\n          },\n          "description": {\n            "type": "string"\n          }\n        },\n        "required": ["id", "universeId", "name", "description"],$2',
		schema: "Roblox.Api.Develop.Models.IPlaceModel",
	},
	{
		// The develop places list sends `null` for the cursor at either end
		// of the list; upstream types both cursors as plain strings.
		appliedMarker:
			'ApiPageResponse_Roblox.Api.Develop.Models.IPlaceModel_": {\n        "type": "object",\n        "properties": {\n          "previousPageCursor": {\n            "type": "string",\n            "nullable": true',
		description: "IPlaceModel page cursors become nullable",
		find: /(ApiPageResponse_Roblox\.Api\.Develop\.Models\.IPlaceModel_": \{\n {8}"type": "object",\n {8}"properties": \{\n {10}"previousPageCursor": \{\n {12}"type": "string")(\n {10}\},\n {10}"nextPageCursor": \{\n {12}"type": "string")(\n {10}\})/,
		isDriftPresent: hasNonNullableCursor,
		replace: '$1,\n            "nullable": true$2,\n            "nullable": true$3',
		schema: "Roblox.Web.WebAPI.Models.ApiPageResponse_Roblox.Api.Develop.Models.IPlaceModel_",
	},
	{
		// The server accepts and returns only the protobuf duration form
		// `<decimal>s`; ajv-formats reads `format: "duration"` as ISO 8601
		// and rejects it. The negative lookahead keeps the gap inside this
		// schema.
		appliedMarker: `specified duration.\\n\\nDefaults to 5 minutes.",\n            ${LUAU_TIMEOUT_PATTERN}`,
		description: "LuauExecutionSessionTask.timeout takes the protobuf duration pattern",
		find: /("LuauExecutionSessionTask": \{(?:(?!\n {6}")[\s\S])*?\n {10}"timeout": \{\n {12}"type": "string",\n {12}"description": "[^"]*",\n {12})"format": "duration",/,
		isDriftPresent: (schema) => at(schema, "properties", "timeout", "format") === "duration",
		replace: `$1${LUAU_TIMEOUT_PATTERN}`,
		schema: "LuauExecutionSessionTask",
	},
];

// Matches a JSON string (group 1, plus group 2 when it is an object key)
// or an object brace. Strings are consumed whole so braces and quotes
// inside them are never read as structure.
const JSON_TOKEN = /("(?:[^"\\]|\\.)*")(\s*:)?|[{}]/g;

/**
 * Sorts every patch whose pre-patch `find` regex misses `text`, or whose
 * application would repeat a key the object already has, by cause. A
 * patch is fixed when its schema exists upstream and no longer has the
 * drift; otherwise, including when the schema is missing, it is
 * reshaped. Patches whose regex matches cleanly are not reported.
 *
 * @param text - Raw upstream schema text to inspect.
 * @returns One line per unmatched patch, naming its description and
 *   schema, grouped by cause.
 * @throws {SyntaxError} If `text` is not valid JSON.
 */
export function classifyUnmatchedPatches(text: string): UnmatchedPatches {
	const schemas = at(JSON.parse(text), "components", "schemas");
	const unmatched = PATCHES.filter((patch) => {
		const { addsDuplicateKey, next } = applyPatch(text, patch);
		return next === text || addsDuplicateKey;
	}).map((patch): ResolvedPatch => ({ patch, schema: at(schemas, patch.schema) }));

	return {
		fixed: unmatched
			.filter(isFixed)
			.map(({ patch }) => `${patch.description} (schema ${patch.schema})`),
		reshaped: unmatched
			.filter((entry) => !isFixed(entry))
			.map(({ patch, schema }) => {
				return isObject(schema)
					? `${patch.description} (schema ${patch.schema})`
					: `${patch.description} (schema ${patch.schema} not found upstream)`;
			}),
	};
}

/**
 * Builds the drift failure message for unmatched patches.
 *
 * @param unmatched - Patches grouped by cause.
 * @returns The message, or `undefined` when no patch is unmatched.
 */
export function formatUnmatchedPatches({ fixed, reshaped }: UnmatchedPatches): string | undefined {
	if (fixed.length === 0 && reshaped.length === 0) {
		return undefined;
	}

	const sections = [
		fixed.length > 0
			? `Fixed upstream (drift gone; remove the PATCHES entry):\n${formatList(fixed)}`
			: undefined,
		reshaped.length > 0
			? `Reshaped upstream (drift still present or schema missing; update find and appliedMarker):\n${formatList(reshaped)}`
			: undefined,
	].filter((section) => section !== undefined);

	return `apply-schema-patches: pre-patch shape no longer present in fresh upstream. Check the upstream diff for each named schema before removing a patch.\n${sections.join("\n")}`;
}

/**
 * Asserts that every patch's pre-patch shape is still present in
 * `vendor/roblox-openapi.json`. Called by `fetch-openapi.ts` after
 * fetching upstream and before {@link applySchemaPatches} runs, so that
 * a freshly-pulled spec which no longer contains a patch's pre-patch
 * shape is reported loudly rather than silently no-op'd by the
 * idempotent path inside {@link applySchemaPatches}.
 *
 * @rejects {Error} If any patch's pre-patch shape is absent from the
 *   freshly-pulled spec, listing fixed and reshaped patches separately.
 */
export async function verifyPatchesStillNeeded(): Promise<void> {
	const text = await readFile(SPEC_PATH, "utf8");
	const message = formatUnmatchedPatches(classifyUnmatchedPatches(text));
	if (message !== undefined) {
		throw new Error(message);
	}
}

/**
 * Applies every drift patch to `text` and reports how many changed it.
 * Each patch is idempotent: when the find regex no longer matches, the
 * patched marker must be present (the patch is already applied). If
 * neither matches, the upstream schema has changed in a way the patch
 * can no longer find, and the function throws so the divergence is
 * caught at refresh time.
 *
 * Patch payloads use `$1`/`$2` capture-group references, so they are
 * passed as replacement strings — a replacer function would insert the
 * `$n` tokens literally and corrupt the spec (that regression is pinned
 * by the round-trip test in `apply-schema-patches.spec.ts`).
 *
 * @param original - Spec text to patch (fresh upstream or already patched).
 * @returns The patched text with counts of applied and already-applied patches.
 * @throws {Error} If a patch's find regex no longer matches and its
 *   applied-marker is also absent, indicating the upstream schema has
 *   shifted under the patch in a way the function cannot reconcile.
 */
export function applyPatchesToText(original: string): {
	readonly already: number;
	readonly applied: number;
	readonly text: string;
} {
	let text = original;
	let applied = 0;
	let already = 0;

	for (const patch of PATCHES) {
		const { addsDuplicateKey, next } = applyPatch(text, patch);
		if (addsDuplicateKey) {
			throw new Error(
				`failed to apply patch: ${patch.description} (duplicate key; upstream may already ship the fix)`,
			);
		}

		if (next !== text) {
			text = next;
			applied += 1;
			continue;
		}

		if (text.includes(patch.appliedMarker)) {
			already += 1;
			continue;
		}

		throw new Error(
			`failed to apply patch: ${patch.description} (upstream schema may have changed)`,
		);
	}

	return { already, applied, text };
}

/**
 * Applies the documented drift corrections to `vendor/roblox-openapi.json`.
 * Reads the file as text, runs {@link applyPatchesToText}, and writes the
 * result back when any patch changed the text.
 *
 * @rejects {Error} If a patch's find regex no longer matches and its
 *   applied-marker is also absent, indicating the upstream schema has
 *   shifted under the patch in a way the script cannot reconcile.
 */
export async function applySchemaPatches(): Promise<void> {
	const original = await readFile(SPEC_PATH, "utf8");
	const { already, applied, text } = applyPatchesToText(original);

	if (applied > 0) {
		await writeFile(SPEC_PATH, text);
		const noun = applied === 1 ? "patch" : "patches";
		console.log(`apply-schema-patches: applied ${applied} ${noun}`);
		return;
	}

	console.log(`apply-schema-patches: no changes (${already} already applied)`);
}

/**
 * Narrows a JSON value to an object.
 *
 * @param value - Value to test.
 * @returns Whether `value` is a non-array object.
 */
function isObject(value: JSONValue | undefined): value is JSONObject {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Walks `keys` down nested JSON objects.
 *
 * @param value - Root value.
 * @param keys - Object keys to follow.
 * @returns The value at the path, or `undefined` when any step is absent.
 */
function at(value: JSONValue | undefined, ...keys: ReadonlyArray<string>): JSONValue | undefined {
	return keys.reduce<JSONValue | undefined>((node, key) => {
		return isObject(node) ? node[key] : undefined;
	}, value);
}

/**
 * Counts keys that repeat an earlier key of the same JSON object.
 * `JSON.parse` keeps the last duplicate silently, so a patch that inserts
 * a key upstream already ships would otherwise go unnoticed.
 *
 * @param text - JSON text to scan.
 * @returns The number of repeated keys.
 */
function countDuplicateKeys(text: string): number {
	const objects: Array<Set<string>> = [];
	let duplicates = 0;

	for (const [token, key, colon] of text.matchAll(JSON_TOKEN)) {
		if (token === "{") {
			objects.push(new Set());
		} else if (token === "}") {
			objects.pop();
		} else if (key !== undefined && colon !== undefined) {
			// A key always sits inside an object in valid JSON.
			const keys = objects.at(-1) ?? new Set<string>();
			if (keys.has(key)) {
				duplicates += 1;
			}

			keys.add(key);
		}
	}

	return duplicates;
}

/**
 * Applies one patch to `text`.
 *
 * @param text - Spec text to patch.
 * @param patch - Patch to apply.
 * @returns The patched text (unchanged when the find regex does not
 *   match), and whether the patch repeats a key the object already has.
 */
function applyPatch(
	text: string,
	patch: Patch,
): { readonly addsDuplicateKey: boolean; readonly next: string } {
	// eslint-disable-next-line unicorn/no-unsafe-string-replacement -- Patch payloads intentionally use `$n` capture-group references; a function replacer would insert them literally (the exact regression pinned by the round-trip spec).
	const next = text.replace(patch.find, patch.replace);
	const addsDuplicateKey = next !== text && countDuplicateKeys(next) > countDuplicateKeys(text);
	return { addsDuplicateKey, next };
}

/**
 * Decides whether upstream has fixed a patch's drift.
 *
 * @param entry - Unmatched patch with its resolved upstream schema.
 * @returns Whether the schema exists and no longer has the drift.
 */
function isFixed({ patch, schema }: ResolvedPatch): boolean {
	return isObject(schema) && !patch.isDriftPresent(schema);
}

/**
 * Formats patch descriptions as an indented bullet list.
 *
 * @param descriptions - Patch descriptions.
 * @returns One `  - ` line per description.
 */
function formatList(descriptions: ReadonlyArray<string>): string {
	return descriptions.map((description) => `  - ${description}`).join("\n");
}

/**
 * Tests a JSON value for array membership.
 *
 * @param value - JSON value expected to be an array.
 * @param item - String to look for.
 * @returns Whether `value` is an array containing `item`.
 */
function includes(value: JSONValue | undefined, item: string): boolean {
	return Array.isArray(value) && value.includes(item);
}

/**
 * Checks the two page cursors of a list response schema.
 *
 * @param schema - Page response schema.
 * @returns Whether either cursor is not marked nullable.
 */
function hasNonNullableCursor(schema: JSONObject): boolean {
	return ["previousPageCursor", "nextPageCursor"].some((cursor) => {
		return at(schema, "properties", cursor, "nullable") !== true;
	});
}

/**
 * Checks the place model for the four fields the list always sends, with
 * the types and formats the patch declares.
 *
 * @param schema - Upstream `IPlaceModel` schema.
 * @returns Whether any field is missing, not required, or has another type or format.
 */
function lacksPlaceModelFields(schema: JSONObject): boolean {
	return PLACE_MODEL_FIELDS.some(({ key, format, type }) => {
		return (
			at(schema, "properties", key, "type") !== type ||
			at(schema, "properties", key, "format") !== format ||
			!includes(at(schema, "required"), key)
		);
	});
}

if (import.meta.main) {
	await applySchemaPatches();
}
