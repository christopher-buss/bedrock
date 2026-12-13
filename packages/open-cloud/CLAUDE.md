# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with
code in this repository.

## Package Overview

`@bedrock-rbx/ocale` is a standalone TypeScript HTTP client for Roblox Open
Cloud APIs. It is designed to be publishable to npm and usable independently of
the Bedrock CLI.

Key characteristics:

- Zero runtime dependencies
- Class-based clients with immutable configuration
- Result types (no exceptions) for explicit error handling
- Subpath exports for optimal tree-shaking
- 100% test coverage requirement
- Dual runtime support: Node.js LTS (24.12+) and Bun 1.3+

The Roblox OpenAPI schema is vendored at `vendor/roblox-openapi.json`; refresh
it via `scripts/fetch-openapi.ts` when upstream changes require it.

## Design Principles

### 1. Result Types Over Exceptions

All client methods return `Promise<Result<T, OpenCloudError>>`:

```typescript
const result = await client.create(params);
if (!result.success) {
	// Handle error explicitly
	console.error(result.err.message);
	return;
}

// TypeScript knows result.data exists here
console.log(result.data.id);
```

### 2. Per-Request Configuration Override

Clients support per-request config overrides (Stainless SDK pattern):

```typescript
const client = new GamePassesClient({
	credential: { apiKey: "main-key", kind: "apiKey" },
});

// Override for this request only
const result = await client.create(params, {
	credential: { apiKey: "asset-upload-key", kind: "apiKey" }, // Different key for moderation safety
	timeout: 60000,
});
```

### 3. Subpath Exports (No Barrel Files)

Import from subpaths, not the root:

```typescript
// Root export only exposes shared utilities
import { RateLimitError, type Result } from "@bedrock-rbx/ocale";
// Resource clients live on subpaths
import { GamePassesClient } from "@bedrock-rbx/ocale/game-passes";
```

The root `@bedrock-rbx/ocale` entry point deliberately does not re-export
resource clients; consumers pay only for the services they import.

One package with subpath exports was chosen over the alternatives. A package per
service (the AWS SDK v3 style) adds install friction and version management. One
monolithic entry point tree-shakes poorly. Open Cloud has about a dozen service
categories, so subpaths stay manageable.

### 4. Rate Limiting and Retries Built-In

The SDK manages concurrency, rate limiting, and retries internally. Consumers
fire requests and the SDK queues them. Pacing is **header-primed**: a budget
gate scoped to each credential and operation reads
`x-ratelimit-remaining`/`-reset` off every response and spaces requests across
that operation's live window (holding until reset once the budget is spent),
self-correcting when the server's real limit differs from the schema. When a
window resets before a fresh response reports the next one, the gate admits only
the window capacity `x-ratelimit-limit` last reported (or the schema's limit),
so a backlog drains at the server's rate. A static per-operation token bucket
sourced from the vendored OpenAPI schema remains the cold-start and
header-absent fallback. Retries are idempotency-aware:

| Operation      | 429 (Rate Limit) | 5xx (Server Error) | Never reached Open Cloud |
| -------------- | ---------------- | ------------------ | ------------------------ |
| Create         | Retry            | Do not retry       | Do not retry             |
| Upload (place) | Retry            | Do not retry       | Retry                    |
| Read/List      | Retry            | Retry              | Retry                    |
| Update         | Retry            | Retry              | Retry                    |
| Delete         | Retry            | Retry              | Retry                    |

Create operations only retry rate limits to prevent duplicate resources (Roblox
does not support idempotency keys).

A 429 that names its wait (`retry-after`, or zero `x-ratelimit-remaining` with
`x-ratelimit-reset`) is waited out without spending `maxRetries`, bounded by the
request deadline and signal. A named wait over 60 seconds fails at once with
`RateLimitWaitRefusedError`.

A 2xx whose body will not parse as JSON is retried on read/list/update/delete
only. It is classified by the synthetic `RESPONSE_UNPARSEABLE` code rather than
by its status (a 200 is in no status allowlist), and the usual grounds do not
apply: a 200 proves the request was processed, so only operations that are safe
to repeat re-issue it. See ADR-010's 2026-08-17 amendment.

"Never reached Open Cloud" covers transient transport failures and responses
served by an edge gateway rather than the API (`ApiError.gatewaySummary`,
classified by the synthetic `GATEWAY_REJECTED` transport code). Place uploads
retry these: a request that was never seen cannot have created a version, and
Roblox dedupes identical place content.

Separately, the transport sends `connection: close` on every upload request
(`isUploadRequest`, the same predicate that drops the default timeout), because
the keep-alive reuse race against Roblox's gateway is what produces those
failures in the first place. That header is meaningless under HTTP/2, which Node
26 negotiates by default, so uploads also carry a dispatcher that pins HTTP/1.1
— built from the runtime's own global dispatcher rather than an undici import,
and skipped entirely when no such global exists (Bun). See ADR-010's 2026-07-31
amendment.

See [ADR-010](../../docs/adr/010-sdk-managed-rate-limiting-and-retry.md) for the
implemented contract, including per-operation token buckets, the send-callback
wiring between queue and retry, and the `onRequest` / `onRetry` / `onRateLimit`
hook semantics.

## Testing Requirements

Every line of production code must be written in response to a failing test. For
the full RED → GREEN → REFACTOR commit cadence and the 100% coverage
requirement, see the root [CLAUDE.md](../../CLAUDE.md) and
[ADR-003](../../docs/adr/003-testing-strategy.md).

Unit tests live alongside their subject as colocated `*.spec.ts` files.
Integration tests live in `tests/integration/` and inject fakes for the two test
seams on `OpenCloudClientOptions`:

- `httpClient`: swap the fetch-backed transport for a recorded fake. Canonical
  fakes are
  [tests/helpers/fake-http-client.ts](tests/helpers/fake-http-client.ts) and the
  simpler [tests/helpers/fake-send.ts](tests/helpers/fake-send.ts) for
  single-call tests.
- `sleep`: swap the `setTimeout`-backed sleep for
  [tests/helpers/fake-sleep.ts](tests/helpers/fake-sleep.ts) so retry and
  rate-limit timing is deterministic.

Use a function reference in `describe()` so tests track renames:

```typescript
describe(buildCreateRequest, () => {
	it("should build request with required fields", () => {
		// Test pure function
	});
});
```

### Writable-keys conformance pins

Update and create operations whose request body is a JSON `$ref` to a component
schema shared with the response (Roblox's pattern for most `Cloud_Update*`
operations) must add a writable-keys pin under `tests/conformance/`. The spec
relies on `readOnly: true` to flag fields the server silently drops from PATCH
bodies, and the pin keeps the parameter interface and the spec in sync at
typecheck and test time.

Templates:
[tests/conformance/universes-writable-keys.spec.ts](tests/conformance/universes-writable-keys.spec.ts)
and
[tests/conformance/places-writable-keys.spec.ts](tests/conformance/places-writable-keys.spec.ts).

Each pin:

1. Declares a const array of writable keys (`as const`).
2. Asserts at module scope that the array equals the parameter interface keys
   minus the URL fields, via `expectTypeOf<...>().toEqualTypeOf<...>()`.
3. Asserts at test time that every entry is non-readOnly on the named OpenAPI
   schema, via `it.for(KEYS)(... listWritablePropertyNames("X") ...)`.

The pin does not apply to `multipart/form-data` bodies (developer-products,
game-passes); those use request-only inline schemas with no `readOnly` flags.

### Rate-limit conformance pins

An operation's `OperationLimit` is sourced from
`x-roblox-rate-limits.perApiKeyOwner` on **that operation**, never on a sibling
that shares a resource or a URL prefix. Two shapes of the same call can be
metered in separate buckets: the Luau Execution submit endpoints are 5/minute at
head and 5/minute version-pinned, each with its own operation key and queue.

New operations add a row to a rate-limit pin under `tests/conformance/`, so the
limit fails the suite if it drifts from the vendored schema or is sourced from
the wrong operation. Template:
[tests/conformance/luau-execution-rate-limits.spec.ts](tests/conformance/luau-execution-rate-limits.spec.ts).

Each pin maps an `operationId` to the spec that calls it and asserts
`spec.operationLimit.maxPerSecond` equals the declared `maxInPeriod` per minute.
Specs that set a `burstCapacity` also pin it to `maxInPeriod`.

### Captured responses

Every new operation ships with at least one response body captured from the live
API, committed under `tests/fixtures/<resource>/` and fed through its parser in
a test. The vendored spec and every hand-written fixture agree with each other,
so only a captured body can fail a parser that is wrong about the server.
Operations whose success response has no body, such as deletes, have nothing to
capture; their client tests already cover the empty response.

Capture with the matching `scripts/probe-*.ts` script, or a one-off call with
your own API key. Name the file by operation and outcome (`get-response.json`,
`list-response.json`, `error-not-found.json`).

Run probes under Node by default, because the Bedrock CLI runs under Node:
`node --env-file-if-exists=.env packages/open-cloud/scripts/<probe>.ts`. A probe
that sends a multipart or binary body must also run under Bun
(`bun --env-file=.env ...`). The two runtimes encode these bodies differently.
For example, Node gives a `Blob` part `filename="blob"` and Bun gives it
`filename=""`, and Roblox reads only the first as a file.

Sanitise before committing:

- Replace ids and identifying values with stable fakes: universe ids become
  `123`, map and item ids become neutral placeholders such as `test-map`.
- Keep the shape verbatim: field names, nesting, value types, `null` values, and
  which fields are present or absent. Keep the encoding too: a URL-encoded path
  segment stays encoded.

The test loads the fixture with `loadFixture` from
`tests/conformance/_helpers.ts`, passes it to the `parse*Response` function, and
asserts on the parsed result. A comment at the top states when and where the
body was captured, what was scrubbed, and any server quirk the fixture pins.
Template:
[src/domains/cloud-v2/memory-store-sorted-maps/parsers.fixtures.spec.ts](src/domains/cloud-v2/memory-store-sorted-maps/parsers.fixtures.spec.ts).

### Server-vs-spec drift

A "malformed response" report means the parser and the server disagree. Work in
this order:

1. **Capture the real response.** Run the probe script, or ask the reporter for
   the raw JSON. Never fix a parser against the shape you expect the server to
   send.
2. **Add a schema patch.** Compare the capture with the vendored spec. If they
   agree, the parser alone is wrong: skip to step 3. Otherwise add a case to
   `scripts/apply-schema-patches.ts` and run
   `bun scripts/apply-schema-patches.ts` to rewrite the vendored spec. Add a
   numbered entry under "Local drift patches" in
   [vendor/README.md](vendor/README.md) that says what the server does, what the
   spec says, and the date and probe that verified it.
3. **Fix the parser.** Commit the capture as a fixture, add a parser test that
   loads it (see [Captured responses](#captured-responses)), and change the
   parser until it passes.

The patch entry stays as the record of the drift. When upstream changes a
patched schema, `refresh-openapi` fails and lists the patch as fixed (the drift
is gone: remove the patch) or reshaped (the drift remains: update its `find`
regex and `appliedMarker`; or the schema is missing: rename or remove the
patch). Check the upstream diff for the named schema before removing a patch.

Example: the sorted-map fixture spec linked above pins three drifts the parser
absorbs, each stated in its header comment and asserted against a captured body.

## Type System Guidelines

1. TypeScript-first: camelCase in the public API (not snake_case like the raw
   Roblox wire format)
2. Strict types: no `any`; prefer `unknown` for untyped data
3. Readonly responses: every response type is immutable
4. Export everything consumers need: all public types are re-exported

```typescript
// Response types are readonly
export interface GamePass {
	readonly id: string;
	readonly name: string;
	readonly isForSale: boolean;
}
```

## Security Considerations

1. API keys must never be logged or included in error messages
2. HTTPS only: no option to disable TLS
3. Zero dependencies: minimizes supply chain attack surface
4. Error sanitization: sensitive payload data is scrubbed before surfacing
5. No client-side API key validation: key formats can change on the Roblox side,
   so the API is the source of truth

## Runtime Compatibility

Supported runtimes:

- Node.js LTS (24.12+) (native `fetch`, `FormData`, `TextEncoder`)
- Bun 1.3+

Use standard web APIs exclusively so code runs on both:

- `fetch()` for HTTP
- `Uint8Array` for binary (not Node.js `Buffer`)
- `TextEncoder` / `TextDecoder` for encoding
- `FormData` for multipart

No Bun-specific APIs.

## Related Documentation

- Root [CLAUDE.md](../../CLAUDE.md): project context and workflow
- [ADR-003](../../docs/adr/003-testing-strategy.md): testing strategy (TDD, 100%
  coverage)
- [ADR-007](../../docs/adr/007-open-cloud-only.md): Open Cloud only (no legacy
  APIs)
- [ADR-008](../../docs/adr/008-zero-runtime-dependencies.md): zero runtime
  dependencies
- [ADR-009](../../docs/adr/009-result-types-over-exceptions.md): Result types
- [ADR-010](../../docs/adr/010-sdk-managed-rate-limiting-and-retry.md): rate
  limiting and retries
- [ADR-011](../../docs/adr/011-simplified-architecture-for-library-packages.md):
  simplified library architecture
- [ADR-012](../../docs/adr/012-class-based-clients-with-per-request-overrides.md):
  class-based clients with per-request overrides
