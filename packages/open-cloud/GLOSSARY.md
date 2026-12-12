# Open Cloud Package

`@bedrock-rbx/ocale` is a typed HTTP client for Roblox's Open Cloud APIs. This
context covers the vocabulary used to organise wire-level code, consumer-facing
client classes, and the relationships between them.

## Language

**Domain**: A Roblox subdomain that hosts a group of HTTP operations
(`gameinternationalization.roblox.com`, `economy.roblox.com`,
`apis.roblox.com`). Mirrors the "Domains" navigation in Roblox's Open Cloud
documentation; the term is taken directly from there so internal code and Roblox
docs share vocabulary. _Avoid_: service, host, base URL

**Resource**: A consumer-facing entity exposed as a single client class
(`UniversesClient`, `BadgesClient`, `GamePassesClient`). The set of Resources
tracks the canonical Features list in Roblox's Open Cloud documentation 1:1; new
top-level Resources are not invented in this codebase, only mirrored from
Roblox. _Avoid_: feature, entity, sub-entity, kind

**Operation**: The atom of the wire layer: one HTTP verb against one URL path,
with its own builder, parser, wire types, and rate-limit metadata. Each
Operation physically lives in exactly one **Domain** (single source of truth)
and may be bound to methods on one or more **Resources**. Term taken from
OpenAPI and from the existing `operationLimit` plumbing in
`internal/resource-client.ts`. _Avoid_: endpoint, action, API call

**Operation Group**: A sub-namespace on a **Resource** client that groups
related **Operations** under a property (e.g.
`universesClient.icon.upload(...)`, `universesClient.badges.list(...)`). Pure
ergonomic grouping; it shares the parent Resource's HTTP client, rate-limit
queue, and per-request override surface. Term taken from Azure SDK conventions,
where Operations grouped by shared context are called Operation Groups. _Avoid_:
facet, sub-client, namespace, subresource

**Wire**: The raw JSON shape that crosses the HTTP boundary: Roblox's snake*case
field names, `null`-bearing values, and unparsed numeric strings as they appear
on request and response bodies, before parsers translate them into the
camelCase, `T | undefined` shapes that **Resources** expose publicly. Wire types
live in each Operation's `wire.ts` and never escape past the parser boundary.
\_Avoid*: raw types, DTO, payload

**Credential**: What authenticates a request to Open Cloud on someone's behalf:
an API key, or an OAuth access token granted to an app by a Roblox user. An
OAuth access token is short-lived and replaced over the life of one
**Credential**. _Avoid_: auth, key (when the Credential may be a token)

**Credential identity**: The stable name of one **Credential** that outlives any
single token it uses. Roblox meters requests per API key owner or per OAuth
authorization, so the identity, never a token value, names whose quota a request
spends. _Avoid_: token, API key (as the quota owner)

**API key owner**: The Roblox user who owns an API key **Credential**. What the
key creates belongs to this user unless the request names a group, for example a
universe's `groupId`. The owner is always a user; for CI, a **Service account**.
_Avoid_: group key, group-owned key (unsupported, see ADR-007's 2026-12-12
amendment)

**Service account**: A dedicated Roblox user that exists only to own the API key
for automated deploys. It holds a group role with the permissions each
group-owned experience needs, and is the fix for any problem a group-owned API
key seems to solve. _Avoid_: bot account

**Rotation**: The exchange of an OAuth refresh token for a new access token and
a new refresh token. The old refresh token stops working, so the new one must be
saved before the new access token is used, or the **Credential** is lost.
_Avoid_: refresh (when the single-use exchange matters), renewal

**Rate-limit queue**: The per-`(Credential identity, Operation)` token bucket
that paces every outbound request for one **Operation** down to that Operation's
per-credential ceiling, serialising concurrent callers. It is the layer that
keeps traffic under Roblox's quota; a caller's own loop does not. The ceiling is
sourced from `x-roblox-rate-limits.perApiKeyOwner` in the vendored schema, which
the live `x-ratelimit-*` response headers are the authority on; trust those over
the human-doc prose quota, which can be stale (Luau-execution `tasks.get` reads
200/min in both the schema and live headers, despite docs prose saying 45/min).
Roblox enforces a fixed, clock-aligned 60s window; our token-bucket model is a
deliberately conservative approximation. On a 429, `retry-after` directs the
next retry. The scheduler currently lets a later `x-ratelimit-reset` take
precedence when `x-ratelimit-remaining` is zero. That is a timing heuristic, not
a cause classifier: a long-window shared limit has also been observed with
non-zero `remaining` and `RESOURCE_EXHAUSTED`. _Avoid_: throttle, debounce, rate
limiter (when the per-key/per-Operation scoping matters)

**Request-quota evidence**: Header and body fields that may describe an
exhausted short or long request meter, including `retry-after`, `x-ratelimit-*`,
`x-envoy-ratelimited`, and an upstream body code. No single field proves that a
request meter caused the 429. Consumers can inspect the safe raw subset on
`RateLimitError.responseHeaders`. _Avoid_: quota classification (unless
corroborated by behavior outside one response)

**Occupied operation capacity**: A resource-specific refusal because active work
occupies the available slots, rather than because a request meter is empty.
Classify this only from positive domain evidence validated for the requested
Resource, such as blocker task references for the submitted universe and place.
_Avoid_: inferring capacity from `RESOURCE_EXHAUSTED`, non-zero `remaining`, or
an absent `x-envoy-ratelimited` header alone

**Ambiguous 429**: A generic `RateLimitError` whose preserved evidence does not
prove whether the upstream cause is request quota, a longer shared meter, or
operation capacity. Ambiguity is part of the public contract; consumers should
not implement an exhaustive semantic switch over the evidence fields.

**Rate-limit source**: The layer that refused a 429, on `RateLimitError.source`.
`"edge"` is the gateway (body `{ "errors": [{ "code": 0, "message": "" }] }`, no
`x-roblox-system-reason` header). `"service"` is the service behind it (a
non-blank `x-roblox-system-reason` header). `"unknown"` has evidence for
neither; a body `code` alone is not evidence. The source classifies the layer
only: the cause stays an **Ambiguous 429**. _Avoid_: reading quota, capacity, or
retry safety from the source

**Retry backoff**: The escalating delay before re-sending a single failed
request that returned a retryable status (429/5xx) without a **Guided wait**,
bounded by `maxRetries`, within one **Operation** call. Concerns one request's
transient failure, not the spacing between distinct reads of a resource.
_Avoid_: poll cadence, rate limiting

**Guided wait**: The delay a 429 names, through `retry-after` or through
`x-ratelimit-remaining: 0` with `x-ratelimit-reset`. A guided wait does not
spend `maxRetries`: the request waits as long as the server keeps asking,
bounded by its **Request deadline** and cancellation. A guided wait over 60
seconds is refused with `RateLimitWaitRefusedError`, which keeps the requested
wait uncapped. _Avoid_: retry (when the attempt count matters)

**Request deadline**: An absolute Unix timestamp carried by one logical
**Operation** call. It spans transport attempts and every SDK-managed admission
wait: retry backoff, the rate-limit queue, and the reported-budget gate. A wait
that cannot fit is refused before sleeping; an in-progress call ends at the same
timestamp with `RequestDeadlineExceededError`. _Avoid_: timeout (which limits
one transport attempt), maximum retry delay (which does not account for elapsed
or nested waits)

**Poll cadence**: The delay between successive reads of a long-running
resource's state (today, a Luau execution task) while waiting for it to reach a
terminal state. Governs latency-to-completion for short runs and, under
concurrency, how much **Rate-limit queue** headroom a long run leaves for newer
ones. A separate concern from **Retry backoff**: it spaces _distinct_ reads, not
retries of one read, and its curve is tuned to task lifetimes, not
transient-failure recovery. _Avoid_: retry, retry backoff, poll interval (when
the distinction from retry matters)

## Relationships

- An **Operation** belongs to exactly one **Domain**.
- A **Resource** binds a method (or an **Operation Group** method) to one or
  more **Operations**.
- The same **Operation** may be bound by methods on multiple **Resources**.
  Roblox docs cross-reference one URL on multiple feature pages, and our public
  API mirrors that by re-exporting from the same wire source without duplicating
  the implementation.
- An **Operation Group** is always nested inside a single **Resource**;
  Operation Groups do not nest inside other Operation Groups.
- Whether to expose a given **Operation** as a flat method on a **Resource** or
  as part of an **Operation Group** is a per-Resource design decision driven by
  developer mental-model: group when the Operations naturally cluster (icon,
  thumbnails, restarts, badges-of-this-universe); leave flat when there's no
  cluster (`get`, `update`, `restartServers`).
- **Wire** types are an implementation detail of an **Operation**; they are
  consumed by builders and produced by parsers, but never appear on a
  **Resource**'s public surface.

## Example dialogue

> **Reviewer:** "Where does the wire code for
> `legacy-badges/v1/universes/{universeId}/badges` live?" **Maintainer:** "In
> the **apis.roblox.com** Domain. That's the upstream host; there's exactly one
> builder/parser pair for that **Operation**, regardless of how it gets
> exposed." **Reviewer:** "But I see it on both
> `BadgesClient.listForUniverse(...)` and `universesClient.badges.list(...)`."
> **Maintainer:** "Right. Both **Resources** bind methods to the same Operation.
> `BadgesClient` is the badge-centric Resource; `universesClient.badges` is an
> **Operation Group** on the Universes Resource that re-exports the
> universe-scoped badge Operations where consumers expect to find them. One
> Operation, two surface bindings."

## Flagged ambiguities

- **"Thumbnails"** is overloaded. Roblox's Features list has a top-level
  "Thumbnails" Feature covering generic thumbnail fetching for any asset, user,
  group, etc.; that is its own Resource (a future `ThumbnailsClient`).
  Separately, the universe-screenshot-carousel mutations (upload/reorder/delete
  on `gameinternationalization.roblox.com`) appear as the `thumbnails` Operation
  Group on the Universes Resource. When the term "thumbnails" appears in this
  codebase, the surrounding context (presence of `universesClient.thumbnails.*`
  vs. `ThumbnailsClient` instantiation) disambiguates.
- **"Localization"** has the same shape. Roblox's Features list has a top-level
  Localization Feature (translation tables, autotranslation): its own Resource.
  Localized name/description/icon mutations for badges, developer products, game
  passes, and universes (also routed through
  `gameinternationalization.roblox.com`) appear as `localization` Operation
  Groups on the relevant per-entity Resources.
