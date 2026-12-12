# Bedrock Core

`@bedrock-rbx/core` is the IaC engine that reconciles user-declared desired
state against live Roblox state via `@bedrock-rbx/ocale`, persisting
per-environment snapshots between deploys. This context covers the vocabulary
used to describe what bedrock manages, how reconciliation is structured, and the
plugin contracts that let third parties extend the engine.

## Language

### Resources

**Resource**: A single instance of a managed Roblox entity that bedrock
reconciles between declared desired state and live state (e.g. a specific game
pass keyed `"vip-pass"`, a specific place keyed `"start-place"`, the singleton
universe keyed `"main"`). _Avoid_: entity, item, thing

**Kind**: The discriminator tag identifying which type of Roblox entity a
**Resource** represents (`"gamePass"`, `"place"`, `"universe"`,
`"developerProduct"`). Surfaced in code as the `ResourceKind` type. _Avoid_:
type, category, sort

**Key**: Stable identifier for a **Resource** within a config (e.g.
`"vip-pass"`), user-supplied for most kinds and synthesized for the universe
singleton (`"main"`); carried across deploys so desired and current state can
correlate even when Roblox-assigned IDs are unknown. Surfaced in code as the
branded `ResourceKey` type. _Avoid_: id, name, slug, handle

**Managed pricing**: The Roblox pricing mode for a game pass or developer
product that sets regional prices from the item's default price and, on eligible
games, runs price tests. A per-item on/off setting; unrelated to **Managed
field**. _Avoid_: regional pricing (its retired predecessor), price optimization
(one part of it). Items that Open Cloud creates without the setting start with
it off (observed 2026-10-23), although the Roblox docs say new items are
enrolled by default

**Visibility**: An experience's public/private classification, declared as
`"public"` or `"private"`; separate from publishing place content, join
eligibility, audiences, and recommendation settings. _Avoid_: activation,
active, isActive, access, published

**Experience icon**: The source-language icon players see for the whole
experience, declared on the universe. It belongs to whichever place is the
universe's start place, so it follows the start place if that changes. _Avoid_:
game icon, universe icon, thumbnail

**Place icon**: The source-language icon of one specific place, declared on that
place. _Avoid_: place thumbnail, sub-place icon

### State

**Desired state**: What a user declares in config for one **Resource**: the
shape bedrock converges toward. Produced by `buildDesired` from flattened inputs
after normalization (file reads, SHA-256 hashing). _Avoid_: target state, spec,
intent

**Current state**: A **Resource**'s last-known shape as persisted in the
**State** file after the most recent reconcile: structurally **Desired state**
plus a nested **Outputs** block. Trusted on the next reconcile rather than
re-fetched from Roblox. _Avoid_: actual state, observed state

**Live state**: A **Resource**'s values as bedrock reads them from Roblox during
a run, as against the **Current state** it last recorded. Covers only what Open
Cloud returns: a local icon path, a file hash, or a place's published content
cannot be read back. _Avoid_: remote state, actual state, observed state, real
state

**Out-of-band edit**: Field-level disagreement between **Current state** and
**Live state** for a tracked **Resource**, caused by a change made outside
bedrock (the Creator Dashboard, another tool, a script). Distinct from
**Drift**, which compares **Desired state** against **Current state**. _Avoid_:
drift, remote drift, live drift, divergence

**Outputs**: The Roblox-assigned identifiers a driver returns after creating or
updating a **Resource** upstream (asset IDs, version numbers, root place IDs).
Nested under each **Current state** entry; absent from **Desired state** because
the user does not supply them. _Avoid_: ids, results, server-assigned fields

**State**: The per-**Environment** snapshot bedrock persists between deploys: a
versioned `BedrockState` carrying the list of **Current state** entries and
unresolved work for that **Environment**. _Avoid_: save, history

**Pending visibility**: A **Visibility** transition whose prerequisites or
remote outcome remain unresolved, distinct from confirmed **Current state**.
_Avoid_: active state, confirmed visibility, pending rebuild

**Environment**: The partition unit for both **State** (each environment has its
own persisted record) and config (per-environment overlays merged onto root).
User-supplied name (e.g. `"production"`, `"staging"`); validated against an
env-name regex. _Avoid_: stage, target, workspace

**Orphan**: A **Resource** with a **Current state** entry and no matching
**Desired state** entry. _Avoid_: deleted resource, abandoned resource

### Reconciliation

**Operation**: A single reconciliation step produced by **Diff** and consumed by
**Apply**: `create` (a **Resource** declared in desired but absent from
current), `update` (a **Resource** present on both sides whose declared fields
differ), `noop` (a **Resource** already reconciled), **Retire**, or **Untrack**.
_Avoid_: action, step, command, change

**Retire**: End management of a **Resource** by hiding the live item as far as
Open Cloud allows, then dropping its **State** entry after success. _Avoid_:
delete, remove, destroy, redact

**Deferred create**: A `create` **Operation** left for a later **Deploy**
because it could not be paid for now: the universe has used its free creation
quota for the day, the **Spend limit** is reached, or a **Paid create** failed
for lack of funds or of permission to spend them. No **State** entry is written,
so the next **Deploy** tries the `create` again. Distinct from a failed
`create`: nothing is wrong with the **Resource** itself. A quota deferral clears
when the quota resets; a funds or permission deferral needs the owner to act.
_Avoid_: queued create, postponed create, partial publish

**Capacity check**: The pre-**Apply** comparison of the `create` and on-sale
**Operations** a **Deploy** needs against what Roblox will accept for the
universe right now (free badge quota, game pass on-sale slots). Without opt-in
it refuses the whole **Deploy** before any **Operation** when capacity falls
short; with opt-in a badge shortfall becomes **Deferred creates**. _Avoid_:
quota check, preflight, limit check

**Paid create**: A `create` **Operation** that spends Robux because the
universe's free creation quota does not cover it. Bedrock sends a Paid create
only when the **Environment** has a **Spend limit** and the run gives spend
approval. _Avoid_: purchase, bought badge, paid badge

**Unconfirmed paid create**: A **Paid create** whose send ended in an error that
does not say whether Roblox made the badge and charged for it. Bedrock records
it for its **Key** and never pays for that **Key** again until a live badge is
adopted or the user confirms none exists. Distinct from a **Deferred create**,
which is known not to exist. _Avoid_: pending charge, lost create

**Spend limit**: The most Robux one **Deploy** may spend on **Paid creates** in
one **Environment**, over all **Kinds**. Declared only on an **Environment**,
never at the root. It has no effect unless the run also gives spend approval.
_Avoid_: budget, cap, max cost

**Payment source**: Who pays for **Paid creates** in one **Environment**.
Absent, the universe owner pays: the user for a user-owned universe, group funds
for a group-owned one. `paymentSource: "user"` makes the API key owner pay with
personal Robux, also on a group-owned universe. Declared only on an
**Environment**, never at the root. _Avoid_: payer, billing account, wallet

**Import**: Start to manage a live item that bedrock does not track. The config
entry names the item's Roblox ID for one **Environment** with `importId`; the
next **Diff** or **Deploy** there records the item's **Live state** as **Current
state** instead of planning a `create`. Nothing is written until that run, so an
Import is reviewed like any other config change. On the tracked universe and
tracked places, Import writes only fields the config leaves unmanaged, and never
changes a declared field (see **Field adoption**). Downloaded icons go to
`.bedrock/assets/`. The opposite of **Untrack**. _Avoid_: attach, claim,
discover

**Field adoption**: **Import** writing the eligible unmanaged fields of the
tracked universe or a tracked place into config, from its **Live state**. It
never changes a declared field. The start place's icon is not eligible: it is
the universe icon. Distinct from **Adoption**, which supplies a `universeId` or
`placeId`. _Avoid_: sync, pull

**Untrack**: End management of a **Resource** by dropping its **State** entry
without touching the live item. _Avoid_: delete, remove, retire

**Key rename**: Moving a **Resource**'s **Current state** from an old **Key** to
a new one of the same **Kind** before **Diff**, so the live item keeps its
Roblox ID. Declared with `movedFrom: "<old key>"` on the new root entry of a
game pass, developer product, or place; a desired place whose `placeId` matches
an **Orphan**'s is renamed without it. _Avoid_: move, migrate, re-key

**Temporary declaration**: A config line that exists only to resolve an
**Orphan**, a **Key rename** or an **Import** (`retired`, `movedFrom` or
`importId`). Each **Diff** and **Deploy** reports, from every **Environment**'s
**State**, whether the line can be dropped or which **Environments** still need
it. _Avoid_: tombstone, migration entry

**Orphan policy**: The root `orphans` setting that decides what an unresolved
**Orphan** does. `"error"` (default) rejects the run before any **Operation**;
`"retire"` gives each unresolved **Orphan** a **Retire** **Operation**, after
**Key renames** resolve. _Avoid_: prune mode, cleanup policy

**Diff**: The pure function from a list of **Desired state** entries and a list
of **Current state** entries to a sequence of **Operations**. Synchronous, no
I/O. _Avoid_: plan, reconciliation plan

**Apply**: The shell step that dispatches live-changing **Operations** to their
matching **Drivers**, handles **Untrack** without a Driver, and collects results
into an updated **Current state** list: required private **Visibility** first,
ordinary resource work with continue-on-failure, required public **Visibility**
last after success. Implemented as `applyOps`. _Avoid_: execute, run, push

**Deploy**: The end-to-end consumer-facing action: load config, build desired,
**Diff**, **Apply**, write **State**. Implemented as `deploy()`, the package's
primary entry point. _Avoid_: run, sync, push, reconcile

**Interrupt**: A request from outside the run to end a **Deploy** early, at any
point after it takes the lock. Bedrock starts no new **Operation** or read,
gives the requests in progress a short time to finish, and then writes **State**
with what finished. The **Deploy** still reports a failure. _Avoid_: cancel,
kill, abort

**Reconcile**: The conceptual umbrella for "make **Current state** converge
toward **Desired state**": what the **Operations** represent (`noop` = already
reconciled, `create` = reconcile an absent **Resource**, `update` = reconcile a
drifted one). Not an action; `Deploy` and `Apply` are the actions at different
scopes. _Avoid_: deploy, apply, sync

**Drift**: Field-level disagreement between **Desired state** and **Current
state** for a paired **Resource**. Detected per-**Kind** by the **Kind
module**'s `fieldsEqual` (boolean) and `changedFieldsBetween` (field-name list);
produces an `update` **Operation** when present, a `noop` when absent. _Avoid_:
divergence, delta

### Plugin contracts

**Driver**: The per-**Kind** plugin contract for the I/O half of reconciliation:
implements `create`, **Retire**, and optionally `update` against upstream Roblox
APIs via `@bedrock-rbx/ocale`, returning **Outputs** on create and update.
Surfaced in code as `ResourceDriver<K>`, registered in a `DriverRegistry` keyed
by **Kind**; name follows the Terraform / Pulumi / Mantle IaC convention for a
per-resource adapter (driven port despite the word). _Avoid_: provider, client,
backend, port

**Kind module**: The per-**Kind** plugin contract for the non-I/O half of
reconciliation: authored-entry schema, `flatten` (project resolved config into
pre-I/O inputs), `normalize` (layer file reads and hashing to produce **Desired
state**), and drift detection (`fieldsEqual` / `changedFieldsBetween`). Surfaced
in code as `ResourceKindModule<K>`, registered in a `KindRegistry` keyed by
**Kind**. _Avoid_: schema module, handler, type module

**State port**: The plugin contract for **State** persistence:
`read(environment)` returns the existing **State** and the **Version** naming
that record, `write(state, expected)` persists a new one fenced against it.
Surfaced in code as `StatePort`; selected at runtime by the user's **Backend**
choice in config. _Avoid_: storage, persistence layer

**Version**: The **Backend**'s own identifier for the exact **State** record a
`read` observed, or for the absence it observed in its place. Carried back into
the write that follows, which fails rather than overwriting a record that moved
in between. A **Backend** whose store has no version primitive carries none, and
its writes overwrite. Surfaced in code as `StateVersion`, paired with the
**State** in a `StateRecord` whose arms admit only the pairings a `read` can
actually observe. _Avoid_: etag, generation, revision, fencing token

**State lock port**: Optional plugin contract for mutual exclusion around a
**Deploy**: takes a hold on one **Environment** before any **Operation** is
applied and gives it up once **State** is written. Surfaced in code as
`StateLockPort`, which also reports who holds an **Environment** without taking
a hold (`inspect`) and takes a hold away whoever holds it (`forceRelease`). A
**Backend** that cannot offer it is still a valid backend; what a backend
supports is declared rather than discovered, so the guarantee in force is
visible when a user chooses where **State** lives. _Avoid_: mutex, semaphore,
guard

**Exclusion**: What is actually in force around one **Deploy**, as against what
the **Backend** could offer: `"exclusive"` when a hold is taken, `"disabled"`
when the **Backend** locks and the config's `state.locking: false` turned it
off, `"none"` when the **Backend** offers none. Surfaced in code as
`StateLockingCapability`. Locking is on by default wherever it is offered, and a
deploy running without it says which of the two reasons applies. _Avoid_:
locking mode, lock level

**Force release**: Taking one **Environment**'s hold away without being the run
that holds it, so a hold left behind by a killed **Deploy** does not have to be
waited out. Surfaced as `forceReleaseStateLockAsync` and `bedrock state unlock`.
Safe because the displaced holder's **State** write is guarded on the
**Version** it read, not on the hold. _Avoid_: force unlock, break lock, steal

**Lease**: The renewable liveness record a lock holder maintains while it works,
so a hold left behind by a **Deploy** that was killed mid-run expires instead of
blocking every later deploy. A holder that kept running but lost its lease still
cannot overwrite the newer **State**, because the **State** write is guarded on
its own. _Avoid_: ttl, timeout, expiry

**Progress port**: Optional plugin contract for receiving per-**Resource** and
aggregate progress events during **Deploy** (started, succeeded, failed, noop,
summary, state-written). Surfaced in code as `ProgressPort` and supplied via
`DeployOptions.progress`; omit to run silently. _Avoid_: logger, reporter,
telemetry

**Backend**: The user-facing discriminator in config that selects which **State
port** adapter to construct at runtime (e.g. `state: { backend: "gist" }` picks
the Gist adapter). Each backend value names exactly one adapter, either built in
to core (`gist`) or contributed by a **Plugin**; two adapters claiming one name
is an error rather than a silent shadowing. Today only the State port is
backend-configurable. _Avoid_: provider, driver, storage

**Plugin**: A separately-installed, opt-in package that extends core through its
public contracts, named by module specifier in the top-level `plugins` config
field (e.g. `plugins: ["@bedrock-rbx/state-s3"]`). Surfaced in code as
`BedrockPlugin`. Core imports each listed plugin when config loads and registers
what it contributes into a `PluginRegistry`; a specifier that fails to load
fails the load rather than being skipped. The first plugin category is a **State
port** **Backend**: the plugin supplies the adapter builder, an arktype schema
fragment for its own `state` keys, the field descriptions `bedrock migrate`
prompts from, and a **Migrate descriptor**. A `StateBackendDeclaration` is where
a backend's name and its schema fragment are claimed. Authored by anyone against
public API; core ships some as first-party packages. _Avoid_: extension, addon,
integration, module

**Migrate descriptor**: What a **Plugin** supplies so `bedrock migrate` can both
read another tool's state from a **Backend** and write the converted **State**
back to it: a translation of that tool's state-location config into bedrock's,
plus the ability to fetch and store bytes at coordinates only the plugin
understands. The plugin never learns the foreign format; core parses it.
_Avoid_: importer, converter, adapter

### Code generation

**Codegen**: Opt-in feature that writes deployed **Outputs** to persisted source
files the game references by **Key** instead of by hardcoded ID. Off by default
— the floor is Mantle parity, where IDs live only in **State** and consuming
them is the user's problem. _Avoid_: scaffolding, templating, asset map

**Emitter**: The user-overridable function that turns deploy state into
generated file content for **Codegen**. Receives state for every declared
**Environment** (fresh for the one just deployed, last-known for the rest) and
returns the files to write; bedrock ships a default so the simple case needs no
code, while a custom emitter owns its layout entirely. _Avoid_: generator,
formatter, template, renderer

**Fused deploy**: The deploy mode for **Codegen** projects, a single `deploy`
invocation composing `provision`, the **Build step**, and `publish` in one pass.
The build always runs, so the deploy environment needs the build toolchain
rather than a pre-built artifact. _Avoid_: two-phase deploy, two-pass, rebuild
deploy

**Build step**: The mechanism that produces place artifacts between `provision`
and `publish`, either a spawned `.bedrock/build.ts` override or a programmatic
`DeployOptions.build` function. It writes each place's artifact to its
configured `filePath` and replaces the retired in-process rebuild hook. _Avoid_:
rebuild hook, builder, compile hook

**Pending rebuild**: A presence-only bookkeeping marker (a place **Key** in the
`$bedrock` envelope's `pendingRebuild` list) recording a place whose assets are
minted but not yet republished. Set at `provision`'s checkpoint and settled by a
green `publish`, so it persists only after a failure and `diff` reports it as
drift. _Avoid_: dirty flag, needs-redeploy, stale marker

**Codegen fingerprint**: A single `Sha256Hex` of emitted **Codegen** output,
stored as `codegenHash` in the `$bedrock` envelope. Bookkeeping only: deploys
thread it through unchanged and nothing gates on it, so it is diff-ignored like
the marker. _Avoid_: checksum, etag, revision, dirty hash

**`$bedrock` namespace**: The reserved, **adapter-private** key on the on-disk
state envelope carrying bedrock's own bookkeeping (the schema `version`, the
**Pending rebuild** list, the **Codegen fingerprint** `codegenHash`, and
**Pending visibility**), distinct from user-declared desired state and
Roblox-returned **Outputs**. Adapters flatten it on read into typed
`BedrockState` fields and re-wrap it on write; nothing outside an adapter sees
the raw key. _Avoid_: metadata, internal, reserved

### Patterns

**Adoption**: The pattern where the user supplies the Roblox identifier
(`universeId`, `placeId`) on the authored entry and bedrock never creates the
upstream entity. The opposite of **Provisioning**. A `universe` or `place` entry
that names its ID is adopted. Distinct from **Import**, which brings an item
that already exists under management. _Avoid_: attach, claim

**Provisioning**: The pattern where bedrock creates the upstream entity and
learns its Roblox identifier as an **Output**. `gamePass` and `developerProduct`
are always provisioned; a `universe` or `place` entry that names no ID is
provisioned. _Avoid_: auto-create

**Template place**: The existing place whose content Roblox copies into a
provisioned place, or into the root place of a provisioned universe. Roblox
cannot make an empty place, so every **Provisioning** of a place or universe
names one. _Avoid_: base place, seed place

**Managed field**: A field whose value bedrock writes and compares for
**Drift**. On a provisioned **Kind** an absent key still takes the **Kind**'s
default (an absent `price` means off sale), so every field is managed. On an
adopted **Kind** an absent key is unmanaged: the **Diff** ignores it and the
**Driver** omits it from the wire request. `none` turns a field off where Roblox
has a real "no value" state. A present `undefined` or `null` is not a third
form: it fails the config load. _Avoid_: writable field, declared field, owned
field

**Redaction**: Per-**Resource** (or per-**Environment**) opt-in to
bedrock-supplied placeholder content on the wire, used to deploy structurally
real but content-hidden resources to pre-release environments. Triggered by a
`redacted` field; the placeholder set is per-**Kind** and may be overridden via
the object form of the `redacted` field on the root entry. _Avoid_: obfuscation,
masking, scrubbing
