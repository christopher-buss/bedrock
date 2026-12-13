import type { Result } from "@bedrock-rbx/ocale";

import { ArkErrors, type } from "arktype";

import {
	asResourceKey,
	asSha256Hex,
	RESOURCE_KEY_PATTERN_SOURCE,
	type ResourceKey,
	type Sha256Hex,
} from "../types/ids.ts";
import { safeStringify } from "./error-chain.ts";
import type { ResourceCurrentState, ResourceRealDisplay } from "./resources.ts";
import type { BedrockState, StateError, UnconfirmedPaidCreate } from "./state.ts";

const OUTPUT_KEY = `[/${RESOURCE_KEY_PATTERN_SOURCE}/]` as const;
const outputScalar = type("number | string.digits");

/**
 * Refuse arrays where an outputs record is expected. An array satisfies a
 * pattern-keyed record (its indices match the key alphabet), so the record
 * shapes need this explicit check.
 *
 * @param record - The value the record shape already accepted.
 * @param ctx - The arktype narrow context, used to report the expectation.
 * @returns `true` for a non-array record, otherwise the `mustBe` failure.
 */
function isNotArray(record: object, ctx: { mustBe: (expected: string) => false }): boolean {
	return !Array.isArray(record) || ctx.mustBe("an object");
}

const nestedOutputs = type({ "+": "reject", [OUTPUT_KEY]: outputScalar }).narrow(isNotArray);
const outputsShape = type({
	"+": "reject",
	[OUTPUT_KEY]: outputScalar.or(nestedOutputs),
}).narrow(isNotArray);

// A state file is untrusted input: anyone with write access to the backend
// (a shared gist, a bucket) can edit it, and codegen writes its keys and
// outputs into game source. So every field that reaches generated source is
// checked here: `key` must match the resource-key alphabet, and `outputs` may
// hold only numeric IDs or counts, at most one level deep (a locale map),
// keyed by that same alphabet. The rest of the
// per-kind resource body (game-pass vs place vs universe) is still validated
// shallowly; full per-kind schemas and brand narrowing are deferred.
// The `$realDisplay` sibling is validated in full, unlike the rest of the
// resource body: `parseStateFile` lifts it straight into `BedrockState`, so a
// malformed digest of real display values would otherwise reach the codegen
// view unchecked.
const resourceShape = type({
	"key": type("string").matching(new RegExp(RESOURCE_KEY_PATTERN_SOURCE)),
	"$realDisplay?": {
		"description?": "string",
		"displayName?": "string",
		"name?": "string",
		"price?": "number",
	},
	"[string]": "unknown",
	"kind": "'badge' | 'developerProduct' | 'gamePass' | 'place' | 'universe'",
	"outputs": outputsShape,
});

// `codegenHash` is constrained to the `Sha256Hex` shape (64 lowercase hex
// chars) at the schema boundary so a malformed digest from old tooling or a
// manual edit is rejected as an untrusted state file rather than branded and
// fed into the rebuild-decision comparison.
const envelopeSchema = type({
	$bedrock: {
		"codegenHash?": "/^[0-9a-f]{64}$/",
		"pendingRebuild?": "string[]",
		"unconfirmedPaidCreates?": type({
			"key": type("string").matching(new RegExp(RESOURCE_KEY_PATTERN_SOURCE)),
			"name": "string",
			"kind?": "'place' | 'universe'",
			"sentAt": "string",
		}).array(),
		"universeVisibility?": {
			"preparation?": "string",
			"status": "'intent' | 'deferred' | 'confirmed'",
			"target": "'public' | 'private'",
			"universeId": "string.digits",
		},
		"version": "1",
	},
	environment: "string",
	resources: resourceShape.array(),
});

/**
 * Project the `realDisplay` map onto the resources array for serialization,
 * attaching each covered resource's real display values as an adapter-private
 * `$realDisplay` sibling. A resource the map does not cover is returned by
 * reference unchanged, never with an `$realDisplay: undefined` key, which
 * `JSON.stringify` would erase but `parseStateFile` and equality checks would
 * not. Exported for direct unit coverage of that distinction.
 *
 * @param resources - The persisted resources, in state-file order.
 * @param realDisplay - The `kind:key`-keyed real-display map, or `undefined`
 *   when nothing is redacted (the resources are returned untouched).
 * @returns The resources, each covered one carrying its `$realDisplay` sibling.
 */
export function coLocateRealDisplay(
	resources: ReadonlyArray<ResourceCurrentState>,
	realDisplay: Readonly<Record<string, ResourceRealDisplay>> | undefined,
): ReadonlyArray<unknown> {
	if (realDisplay === undefined) {
		return resources;
	}

	return resources.map((resource) => {
		const real = realDisplay[`${resource.kind}:${resource.key}`];
		return real === undefined ? resource : { ...resource, $realDisplay: real };
	});
}

/**
 * Serialize a {@link BedrockState} to the on-disk JSON representation used by
 * state-port adapters.
 *
 * The on-disk shape wraps the in-memory state with a
 * `$bedrock: { version: N }` envelope so that a future breaking change to the
 * schema can be detected and rejected at parse time rather than silently
 * accepted. The top-level `version` field is not duplicated on disk.
 *
 * A non-empty `pendingRebuild` set is written as a `pendingRebuild` list of
 * keys alongside `version` inside the envelope; an empty or absent set is
 * omitted so a happy-path file never shows the marker. A present `codegenHash`
 * is likewise stored alongside `version`; an absent one is omitted.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { serializeStateFile, type BedrockState } from "@bedrock-rbx/core";
 *
 * const state: BedrockState = {
 *     environment: "production",
 *     resources: [],
 *     version: 1,
 * };
 *
 * const wire = serializeStateFile(state);
 * expect(JSON.parse(wire)).toStrictEqual({
 *     $bedrock: { version: 1 },
 *     environment: "production",
 *     resources: [],
 * });
 * ```
 *
 * @param state - The in-memory state snapshot to serialize.
 * @returns A pretty-printed JSON string ready to hand to a state adapter's write method.
 */
export function serializeStateFile(state: BedrockState): string {
	const envelope = {
		$bedrock: bedrockMeta(state),
		environment: state.environment,
		resources: coLocateRealDisplay(state.resources, state.realDisplay),
	};
	return JSON.stringify(envelope, undefined, 2);
}

/**
 * Parse state-file contents a caller already has in hand, where "no file"
 * is not one of the outcomes. An adapter read, which may legitimately find
 * nothing, goes through {@link parseStateFile} instead.
 *
 * @since 0.2.0
 *
 * @example
 *
 * ```ts
 * import { parseStateContents } from "@bedrock-rbx/core";
 *
 * const parsed = parseStateContents(
 *     JSON.stringify({ $bedrock: { version: 1 }, environment: "production", resources: [] }),
 *     "s3://my-bucket/production.json",
 * );
 *
 * expect(parsed.success).toBeTrue();
 * if (parsed.success) {
 *     expect(parsed.data.environment).toBe("production");
 * }
 * ```
 *
 * @param raw - Raw file contents.
 * @param file - Adapter-specific identifier included in any `StateError`.
 * @returns `Ok(state)` for a parseable file, or `Err(StateError)` for
 * anything that cannot be trusted.
 */
export function parseStateContents(raw: string, file: string): Result<BedrockState, StateError> {
	const parsed = parseJson(raw, file);
	if (!parsed.success) {
		return parsed;
	}

	const validated = envelopeSchema(parsed.data);
	if (validated instanceof ArkErrors) {
		return errState(file, `invalid state file: ${validated.summary}`);
	}

	return { data: toState(validated), success: true };
}

/**
 * Parse a raw on-disk state file into a {@link BedrockState}.
 *
 * A backend that reports "no state file for this environment yet" must pass
 * `undefined`: that distinguishes a legitimate first deploy from a file that
 * exists but cannot be trusted.
 *
 * A `pendingRebuild` list inside the envelope is hydrated back into the typed
 * set; an absent or empty list leaves the field off the parsed state. A
 * pre-existing v1 file without the field parses unchanged.
 *
 * @since 0.1.0
 *
 * @example
 *
 * ```ts
 * import { parseStateFile } from "@bedrock-rbx/core";
 *
 * const freshStart = parseStateFile(undefined, "gist:abc123/state.production.json");
 * expect(freshStart.success).toBeTrue();
 * if (freshStart.success) {
 *     expect(freshStart.data).toBeUndefined();
 * }
 * ```
 *
 * @param raw - Raw file contents as a string, or `undefined` when the
 * backend reports no file exists yet.
 * @param file - Adapter-specific identifier included in any `StateError`
 * surfaced during parsing.
 * @returns `Ok(undefined)` for a missing file, `Ok(state)` for a parseable
 * file, or `Err(StateError)` for anything that cannot be trusted.
 */
export function parseStateFile(
	raw: string | undefined,
	file: string,
): Result<BedrockState | undefined, StateError> {
	if (raw === undefined) {
		return { data: undefined, success: true };
	}

	return parseStateContents(raw, file);
}

function unconfirmedOf(creates: ReadonlyArray<UnconfirmedPaidCreate> | undefined): {
	unconfirmedPaidCreates?: ReadonlyArray<UnconfirmedPaidCreate>;
} {
	return creates === undefined || creates.length === 0 ? {} : { unconfirmedPaidCreates: creates };
}

function bedrockMeta({
	codegenHash,
	pendingRebuild,
	unconfirmedPaidCreates,
	universeVisibility,
	version,
}: BedrockState): {
	codegenHash?: Sha256Hex;
	pendingRebuild?: ReadonlyArray<ResourceKey>;
	unconfirmedPaidCreates?: ReadonlyArray<UnconfirmedPaidCreate>;
	universeVisibility?: BedrockState["universeVisibility"];
	version: 1;
} {
	const marker =
		pendingRebuild === undefined || pendingRebuild.size === 0
			? {}
			: { pendingRebuild: [...pendingRebuild] };
	const hash = codegenHash === undefined ? {} : { codegenHash };
	return {
		...hash,
		...marker,
		...unconfirmedOf(unconfirmedPaidCreates),
		version,
		...(universeVisibility === undefined ? {} : { universeVisibility }),
	};
}

// Developer-product fields Roblox retired on 2026-07-20. State written by
// an earlier release may still carry them; dropping them on load keeps that
// state loadable and lets the next write leave them out.
const RETIRED_RESOURCE_FIELDS: ReadonlySet<string> = new Set([
	"isRegionalPricingEnabled",
	"storePageEnabled",
]);

function withoutRetiredFields(resource: Record<string, unknown>): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(resource).filter(([field]) => !RETIRED_RESOURCE_FIELDS.has(field)),
	);
}

function splitRealDisplay(rawResources: typeof envelopeSchema.infer.resources): {
	realDisplay: Record<string, ResourceRealDisplay> | undefined;
	resources: ReadonlyArray<ResourceCurrentState>;
} {
	const realDisplay: Record<string, ResourceRealDisplay> = {};
	const resources = rawResources.map(({ $realDisplay, ...rest }) => {
		if ($realDisplay !== undefined) {
			realDisplay[`${rest.kind}:${rest.key}`] = $realDisplay;
		}

		// `resourceShape` deliberately validates the resource body shallowly
		// (see its comment), so the parsed entry carries `[string]: unknown`
		// rather than a per-kind shape. Constructing a `ResourceCurrentState`
		// soundly needs the per-kind schemas and brand narrowing that comment
		// defers.
		// eslint-disable-next-line ts/no-unsafe-type-assertion -- shallow-by-design resource schema
		return withoutRetiredFields(rest) as unknown as ResourceCurrentState;
	});

	return {
		realDisplay: Object.keys(realDisplay).length > 0 ? realDisplay : undefined,
		resources,
	};
}

function toState(validated: typeof envelopeSchema.infer): BedrockState {
	const { realDisplay, resources } = splitRealDisplay(validated.resources);
	const pendingKeys = validated.$bedrock.pendingRebuild;
	const pendingRebuild =
		pendingKeys === undefined || pendingKeys.length === 0
			? undefined
			: new Set(pendingKeys.map((key) => asResourceKey(key)));
	const rawCodegenHash = validated.$bedrock.codegenHash;
	const codegenHash = rawCodegenHash === undefined ? undefined : asSha256Hex(rawCodegenHash);

	return {
		...(codegenHash === undefined ? {} : { codegenHash }),
		...(validated.$bedrock.universeVisibility === undefined
			? {}
			: { universeVisibility: validated.$bedrock.universeVisibility }),
		environment: validated.environment,
		...(pendingRebuild === undefined ? {} : { pendingRebuild }),
		...(realDisplay === undefined ? {} : { realDisplay }),
		resources,
		...unconfirmedOf(
			validated.$bedrock.unconfirmedPaidCreates?.map((create) => {
				return { ...create, key: asResourceKey(create.key) };
			}),
		),
		version: 1,
	};
}

function parseJson(raw: string, file: string): Result<JSONValue, StateError> {
	try {
		return { data: JSON.parse(raw), success: true };
	} catch (err) {
		const message = safeStringify(err);
		return {
			err: { file, kind: "stateError", reason: `malformed JSON: ${message}` },
			success: false,
		};
	}
}

function errState(file: string, reason: string): Result<BedrockState, StateError> {
	return {
		err: { file, kind: "stateError", reason },
		success: false,
	};
}
