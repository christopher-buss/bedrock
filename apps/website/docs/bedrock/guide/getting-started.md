# Getting Started

Bedrock is an Infrastructure-as-Code tool for Roblox. You declare the resources
you want in a config file. Bedrock reconciles them against the live state
through [`@bedrock-rbx/ocale`](/ocale/guide/getting-started), applies the
difference, and persists what it deployed.

The fastest path is the `bedrock` CLI driven by a `bedrock.config.ts` file. The
same reconciliation is available programmatically through
[`deploy()`](/bedrock/api/functions/deploy), and the low-level pipeline that
`deploy()` is built from is exported too for advanced use.

## Install

:::tabs key:pm == pnpm

```sh
pnpm add @bedrock-rbx/core
```

== npm

```sh
npm install @bedrock-rbx/core
```

== bun

```sh
bun add @bedrock-rbx/core
```

== yarn

```sh
yarn add @bedrock-rbx/core
```

== rokit

```sh
rokit add christopher-buss/bedrock
```

:::

The Rokit install is a standalone `bedrock` binary that needs no JavaScript
runtime. It loads Luau, YAML, JSON, TOML and self-contained TypeScript and
JavaScript configs on its own. A config that imports a package, such as
`@bedrock-rbx/core/config` below or a plugin listed under `plugins`, needs that
package installed in the project's `node_modules`. `.bedrock/*.ts` overrides run
on the Bun runtime the binary embeds. A Luau config needs
[`lute`](https://github.com/luau-lang/lute) on `PATH`, which Rokit can install
too: `rokit add luau-lang/lute@1.0.1-nightly.20261021`.

Each release archive carries a build provenance attestation. To confirm that an
archive downloaded from the
[releases page](https://github.com/christopher-buss/bedrock/releases) was built
by this repository's release workflow, run:

```sh
gh attestation verify bedrock-<version>-<platform>.zip \
  --repo christopher-buss/bedrock \
  --signer-workflow christopher-buss/bedrock/.github/workflows/release-binaries.yaml
```

## Write a config

Create a `bedrock.config.ts` at your project root. Use
[`defineConfig`](/bedrock/api/functions/defineConfig) for full type inference;
it returns its argument unchanged, so it costs nothing at runtime.

```ts
import { defineConfig } from "@bedrock-rbx/core/config";

export default defineConfig({
	environments: {
		production: {
			places: { "start-place": { placeId: "1234567890" } },
			universe: { universeId: "9876543210" },
		},
	},
	passes: {
		"vip-pass": {
			name: "VIP Pass",
			description: "Grants VIP perks.",
			icon: { "en-us": "assets/vip-icon.png" },
			price: 500,
		},
	},
	places: {
		"start-place": {
			displayName: "Start Place",
			filePath: "places/start.rbxl",
		},
	},
	state: { backend: "gist", gistId: "abc123def456" },
	universe: { voiceChatEnabled: true },
});
```

What each block declares:

- **`passes`** — game passes, keyed by a stable user-chosen `ResourceKey`. Each
  entry carries a `name`, `description`, an optional locale-keyed `icon`
  (`"en-us"` path), and an optional `price` in Robux (omit it, or write `$none`,
  for an off-sale pass). You point at an icon file; Bedrock hashes its contents
  so an unchanged icon is not re-uploaded. Omit `icon` and Roblox gives the pass
  its default icon. If you remove `icon` from an existing pass, Bedrock keeps
  the live icon.
- **`places`** — the root entry holds the bits every environment shares: a
  `filePath` to the `.rbxl`/`.rbxlx` file, plus `displayName`, `description`,
  and `serverSize`. All four are optional. The Roblox `placeId` is _not_ here —
  it is environment-specific. Omit `filePath` to manage a place's configuration
  without uploading it (see below). An environment that gives a place no
  `placeId` provisions it (see
  [Provision Universes and Places](/bedrock/guide/provision-universes-and-places)).
- **`universe`** — the managed universe settings. `universeId` is a string of
  digits for an existing universe. Omit it, and name the root place's entry in
  `startPlace`, to have bedrock create the universe (experimental; see
  [Provision Universes and Places](/bedrock/guide/provision-universes-and-places)).
  Other managed fields include `visibility`, `voiceChatEnabled`, `displayName`,
  per-device join toggles (`consoleEnabled`, `mobileEnabled`, …), social links,
  and `privateServerPriceRobux`. Anything you omit stays unmanaged. Write
  `$none` on `privateServerPriceRobux` to turn private servers off, or on a
  social link to remove it.
- **`environments`** — per-environment overlays, keyed by environment name. Each
  `places` overlay supplies that environment's `placeId` (the key must match a
  root `places` key); `filePath` falls through from the root entry. Overlays on
  `passes`, `products`, `places`, and `universe` override root fields by key. A
  field the overlay omits keeps the root value. A field the overlay sets to
  `$none` is off in that environment: `price: $none` on a pass or product
  overlay takes it off sale there.
- **`state`** — where Bedrock persists the deployed state. The Gist backend
  takes a `gistId`; the GitHub token is read from `BEDROCK_GITHUB_TOKEN`.

::: tip universeId placement

Declare `universeId` **either** on the root `universe` block (one universe for
every environment) **or** on each `environments[name].universe` overlay (a
distinct universe per environment) — never both. The schema rejects a config
that sets it in both places. An environment with no `universeId` provisions its
own universe.

:::

::: tip Turn a field off with `$none`

`$none` works the same in every format. A TypeScript config imports `none` from
`@bedrock-rbx/core/config`; YAML, JSON, and Luau write the string `"$none"`:

```luau
environments = {
	staging = { products = { ["gem-pack"] = { price = "$none" } } },
},
```

Only a pass or product `price`, `privateServerPriceRobux`, and the universe
social links accept `$none`. A field set to `null` or `undefined` fails the
load, in the main file and in every `extends` layer: write `$none` to turn the
field off, or remove the key to inherit it.

:::

### Manage experience visibility

`universe.visibility` declares the experience's public/private classification.
Set it to `"public"` or `"private"`; Bedrock calls Ocale's activation or
deactivation operation rather than sending visibility in a universe PATCH.

```ts
import { defineConfig } from "@bedrock-rbx/core/config";

export default defineConfig({
	environments: {
		production: {
			universe: { universeId: "9876543210", visibility: "public" },
		},
		staging: {
			universe: { universeId: "9876543211", visibility: "private" },
		},
	},
	state: { backend: "gist", gistId: "abc123def456" },
});
```

The same field is available in YAML, JSON, JavaScript, and Luau configs, and on
programmatic `UniverseDesiredState`. Only the two strings above are accepted:
authored `null`, explicit `undefined`, `none`/`"$none"`, and `"unspecified"` are
invalid.

Omitting visibility from the resolved config leaves it unmanaged and sends no
visibility request. An environment that omits the field inherits the root value;
an explicit environment value overrides it. To manage visibility only in
selected environments, leave it out of the root `universe` block and set it in
those overlays, as above.

The first declaration reconciles the value. Subsequent noops trust the last
confirmed State, so ordinary deploys do not detect changes made in Creator
Dashboard. After a successful run records omission, declaring the field again
reconciles it instead of trusting an old value. An unresolved earlier transition
also requires reconciliation, even if the current declaration matches an older
snapshot. Omitting the field cancels active management without converting an
unknown remote outcome into a confirmation.

::: warning Making an experience private removes players

Roblox removes players when an experience becomes private. A required private
transition runs before other resource changes. If it fails or cannot be
confirmed, Bedrock stops before those changes. Later failures leave a confirmed
private transition in place; Bedrock does not roll it back.

:::

A required public transition runs after all configured work succeeds. A fused
deploy waits for provision, codegen when enabled, build, and all place
publishing. A config-only deployment waits for its configured work alone. An
already-public experience stays public during updates: Bedrock adds no temporary
deactivation cycle.

For a split pipeline with artifact-backed places, `provision` defers public
activation. Run your build and tests before `publish`:

```sh
pnpm bedrock provision --env production
pnpm bedrock build --env production
pnpm test
pnpm bedrock publish --env production
```

Publish can complete activation only after successful preparation for the
current resolved config and universe, and completion of every owed place
publish. A failed provision must be retried successfully; a pending-rebuild
marker alone does not authorize activation. An unchanged artifact can satisfy
owed publishing without another upload. With no artifact-backed places,
provision can finish activation after its own work succeeds.

Each stage resolves the current config. Removing visibility between stages
cancels pending activation without a Roblox write. Changing it to private
requires the private transition before further resource changes. A pending
request for an older config or a different universe cannot authorize activation.

Visibility success confirms that transition only. It does not publish place
content, establish release eligibility, guarantee that a player can join, or
configure audiences or recommendation settings. Bedrock sends no separate
audience writes, and the upstream evidence does not establish whether every
existing audience combination is preserved by activation.

The API key needs `legacy-universe:manage` for visibility writes and
`universe:read` for verification of an ambiguous timeout. Activation can fail
with HTTP 403 when, among other causes, a content maturity rating is missing.
Ocale verifies an ambiguous HTTP 504 by reading visibility. A failed read,
missing read permission, or an unspecified or opposite value leaves the
transition unconfirmed. Bedrock adds no blind retry around that result.

Mantle migration maps `experienceActivation.isActive: true` to `"public"` and
`false` to `"private"` in both config and migrated Current state. Imported State
is Mantle's last-known snapshot; migration makes no Roblox writes. Independently
unsupported settings such as friends-only access still produce blocked warnings.

### Manage a place without uploading it

`filePath` is optional. A place entry that omits it is a **config-only place**:
Bedrock reconciles its `displayName`, `description`, and `serverSize` against
the existing Roblox place and never reads or publishes a file.

```ts
export default defineConfig({
	environments: {
		production: {
			places: { "start-place": { placeId: "1234567890" } },
		},
	},
	places: {
		"start-place": {
			description: "Where every session begins.",
			displayName: "Start Place",
			serverSize: 50,
		},
	},
	state: { backend: "gist", gistId: "abc123def456" },
});
```

Use this when another tool already publishes your places — Studio, or an
existing pipeline — and you want Bedrock to own the declared configuration only.
A config-only place needs no build step, so a codegen project whose places are
all config-only deploys without a `.bedrock/build.ts`.

::: warning Whole-place, not per-environment

Omitting `filePath` applies to the place everywhere. An environment overlay can
supply a path the root entry omits, but cannot clear one the root entry
declares.

:::

Config files are discovered automatically as
`bedrock.config.{ts,js,mjs,yaml,yml,json,luau}` at the project root, or under a
`.bedrock/` directory if the root has none.

## Deploy from the CLI

Set the two credentials Bedrock reads from the environment, then deploy:

```sh
export BEDROCK_API_KEY="<open-cloud-api-key>"
export BEDROCK_GITHUB_TOKEN="<github-token-with-gist-scope>"

pnpm bedrock deploy --env production
```

`@bedrock-rbx/core` installs locally, so run its `bedrock` binary through your
package manager — `pnpm bedrock` (shown here), `npx bedrock`, or `bunx bedrock`.

To preview the operations a deploy _would_ apply without writing any state, run
a dry run first:

```sh
pnpm bedrock diff --env production
```

`diff` prints the pending creates and updates per environment (or `No drift`
when everything matches). `--env` repeats for multiple environments, and
`--config` overrides config discovery. A `migrate` command is also available to
translate a Mantle state file into a Bedrock project.

`diff` takes no lock, so it never queues behind a running deploy. When the
backend can report one, a diff computed while a deploy holds the environment
says who holds it and that the answer may already be out of date.

### Adopt fields set on the Creator Hub

A field your config omits is unmanaged: Bedrock leaves it as it is on Roblox. To
bring such fields, such as an icon set by hand, under management, import the
universe and its places:

```sh
pnpm bedrock import --kind universe,place
```

To adopt the universe and every place without the picker, add `--yes`:

```sh
pnpm bedrock import --yes --kind universe,place
```

To adopt one place, name it with `--select`, which needs `--yes`. Replace
`1234567890` with the ID of your place:

```sh
pnpm bedrock import --yes --select place:1234567890
```

Import writes only fields that your config omits and never changes a declared
field. It saves downloaded icons under `.bedrock/assets/`. Commit that directory
with the config change.

### Take a stuck lock away

A deploy killed between taking its lock and giving it up leaves the environment
held. On a backend that leases its locks the hold expires on its own; until it
does, `state unlock` takes any hold away and names the run it displaced:

```sh
pnpm bedrock state unlock --env production
```

The displaced run is not stopped by this, and does not need to be: its state
write is conditional on the state it read, so it fails rather than overwriting
whatever the next deploy records. A backend that takes no lock reports that
there is nothing to take away; an environment whose config turned locking off
still has any hold an earlier run left behind cleared.

### Recover a state write that failed

A deploy applies to Roblox first and records what it did afterwards, so a state
write the backend refuses leaves resources live but untracked. When that
happens, Bedrock names the resources it applied but could not record and writes
the unsaved state to `.bedrock/recovery/<environment>.json`. Push that file to
the configured backend once the cause is fixed:

```sh
pnpm bedrock state push --env production
```

The push reports how many resources it wrote, and refuses a file that does not
parse or that records a different environment. A pushed file is then removed, so
it cannot be replayed over a later deploy's record. A deploy whose state write
succeeded writes no recovery file.

Visibility transitions have an additional durable checkpoint. Bedrock records
transition intent before either visibility request and checkpoints completed
resource work before making an experience public. If a required State write
fails, Bedrock sends no visibility request. Confirmed work survives other
failures, so retrying activation does not recreate completed passes or products.

A confirmed transition whose final State write fails appears in
`stateWriteFailed.unsavedState` and the recovery file. An interrupted request or
unconfirmed response instead remains unresolved in State until a later attempt
verifies or reconciles it. Pushing a recovery file containing confirmed work
does not verify an unknown remote outcome. Keep the visibility bookkeeping
intact when recovering State; it is scoped to the universe and prevents a stale
public/private snapshot from becoming a false noop.

## Deploy programmatically

[`deploy()`](/bedrock/api/functions/deploy) runs the same reconcile end-to-end.
Pass the target `environment`; every other dependency — config, state backend,
driver registry — is default-constructed from the discovered config and the
`BEDROCK_API_KEY` / `BEDROCK_GITHUB_TOKEN` environment variables.

```ts
import { deploy, getEnvironment } from "@bedrock-rbx/core";

import process from "node:process";

const environment = getEnvironment();
if (!environment.success) {
	console.error(environment.err);
	process.exit(1);
}

const result = await deploy({ environment: environment.data });

if (!result.success) {
	console.error(result.err);
	process.exit(1);
}
```

[`getEnvironment()`](/bedrock/api/functions/getEnvironment) resolves the target
from a `--env` flag or the `BEDROCK_ENVIRONMENT` variable, so the same script
works whether you invoke it directly or through the CLI's override mechanism.

To authenticate without `BEDROCK_API_KEY`, pass a `credential`. Every Open Cloud
client of the default registry uses it, and `BEDROCK_API_KEY` is not read. It
takes the same shape as an Ocale
[`Credential`](/ocale/api/index/type-aliases/Credential): an API key or an OAuth
access-token provider. `credential` and `registry` are mutually exclusive.

```ts
const result = await deploy({
	credential: { apiKey: process.env.ROBLOX_API_KEY ?? "", kind: "apiKey" },
	environment: environment.data,
});
```

`deploy()` returns `Promise<Result<BedrockState, DeployError>>`. Errors are
returned, not thrown — narrow on `result.success`. The
[`DeployError`](/bedrock/api/type-aliases/DeployError) is stage-tagged: branch
on `result.err.kind` (`configLoadFailed`, `stateReadFailed`, `applyFailed`, …)
to tell a missing config apart from a failed apply.

## Advanced: the low-level pipeline

`deploy()` is built from a pipeline of exported primitives:
`buildDesired → diff → applyOps`. Reach for them when you need to drive a stage
yourself — a custom orchestration, a bespoke state source, or a test harness.

### Build desired state

[`buildDesired`](/bedrock/api/functions/buildDesired) reads each file-backed
input, computes a SHA-256 hash of its contents, and returns the normalized
`ResourceDesiredState[]` the pure core consumes. Inject `readFile` so the step
stays testable against a fake filesystem:

```ts
import { buildDesired, flattenConfig, loadConfig, selectEnvironment } from "@bedrock-rbx/core";

import { readFile } from "node:fs/promises";

const config = await loadConfig();
if (!config.success) {
	throw new Error(config.err.kind);
}

const resolved = selectEnvironment(config.data, "production");
if (!resolved.success) {
	throw new Error(resolved.err.kind);
}

const inputs = flattenConfig(resolved.data);
const desired = await buildDesired(inputs, (path) => readFile(path));
if (!desired.success) {
	throw new Error(desired.err.kind);
}
```

[`loadConfig`](/bedrock/api/functions/loadConfig) discovers and validates the
`bedrock.config.*` file, `selectEnvironment` merges the chosen environment's
overlays onto the root config, and `flattenConfig` turns that resolved config
into the flat tagged input list `buildDesired` expects.

### Compute the diff

[`diff`](/bedrock/api/functions/diff) is pure and synchronous. It produces one
[`Operation`](/bedrock/api/type-aliases/Operation) per desired resource:

- `create` when the key is absent from current state.
- `update` when the key is present and a field drifted.
- `noop` when the key is present and every field matches.

```ts
import { diff, type ResourceCurrentState } from "@bedrock-rbx/core";

// Current state is the snapshot Bedrock deployed last time. On a first deploy
// it is empty; otherwise load it from your StatePort.
const current: ReadonlyArray<ResourceCurrentState> = [];

const ops = diff(desired.data, current);
```

### Build a driver registry

A [`DriverRegistry`](/bedrock/api/type-aliases/DriverRegistry) maps every
`ResourceKind` to a [`ResourceDriver`](/bedrock/api/interfaces/ResourceDriver) —
an _object_ with a `create` method (and an optional `update`), not a bare
function. Build the default registry, which wires each kind to its
`@bedrock-rbx/ocale` client, with
[`buildDefaultRegistry`](/bedrock/api/functions/buildDefaultRegistry):

```ts
import { buildDefaultRegistry } from "@bedrock-rbx/core";

import { readFile } from "node:fs/promises";
import process from "node:process";

const registry = buildDefaultRegistry({
	config: resolved.data,
	getEnv: (name) => process.env[name],
	readFile: (path) => readFile(path),
});
if (!registry.success) {
	throw new Error(registry.err.kind);
}
```

It reads `BEDROCK_API_KEY` through the injected `getEnv` seam and
`config.universe.universeId`, returning a typed `missingCredential` or
`registryConfigMissing` error rather than throwing.

Pass a `credential` to build the clients from it instead; `getEnv` is then not
called for `BEDROCK_API_KEY`:

```ts
const oauthRegistry = buildDefaultRegistry({
	config: resolved.data,
	credential: { getAccessToken, identity: "123456", kind: "oauth" },
	getEnv: (name) => process.env[name],
	readFile: (path) => readFile(path),
});
```

Here `getAccessToken` returns a current OAuth access token, for example one from
Ocale's
[`createOAuthTokenRefresher`](/ocale/api/index/functions/createOAuthTokenRefresher).

### Apply the operations

[`applyOps`](/bedrock/api/functions/applyOps) dispatches each non-noop op to its
driver and returns
`Result<ReadonlyArray<ResourceCurrentState>, AggregateApplyError>`. It is
continue-on-failure for ordinary resource operations. A required private
transition is the exception: failure or uncertainty stops the batch before other
resource changes. Public transitions run only after the supplied batch succeeds.

```ts
import { applyOps } from "@bedrock-rbx/core";

const result = await applyOps(ops, registry.data);
if (!result.success) {
	for (const failure of result.err.failures) {
		console.error(`${failure.key}: ${failure.kind}`);
	}

	process.exit(1);
}
```

On failure the error is an
[`AggregateApplyError`](/bedrock/api/interfaces/AggregateApplyError), not an
`OpenCloudError`: `result.err.applied` holds the survivors and
`result.err.failures` is a non-empty array of
[`ApplyError`](/bedrock/api/type-aliases/ApplyError), one per failing op, each
carrying a `key` and a cause. Iterate `failures` to report them.

Direct `applyOps()` orders only the batch you supply. It cannot wait for a
future build, tests, or another batch, and it performs no hidden State writes.
Its caller owns stage sequencing, transition-intent persistence, resource
checkpoints, and recovery of confirmed and unresolved outcomes. Use `deploy()`,
or the matching `provision()` and `publish()` stages, for the built-in durable
visibility workflow.

## Reference

- [`deploy`](/bedrock/api/functions/deploy): high-level end-to-end reconcile
- [`defineConfig`](/bedrock/api/functions/defineConfig): typed config helper
- [`loadConfig`](/bedrock/api/functions/loadConfig): discover and validate
  config
- [`getEnvironment`](/bedrock/api/functions/getEnvironment): resolve the target
  environment
- [`diff`](/bedrock/api/functions/diff): pure reconciliation
- [`buildDesired`](/bedrock/api/functions/buildDesired): file-backed
  desired-state assembly
- [`buildDefaultRegistry`](/bedrock/api/functions/buildDefaultRegistry): default
  driver table
- [`applyOps`](/bedrock/api/functions/applyOps): dispatch operations to drivers
- [`Operation`](/bedrock/api/type-aliases/Operation): discriminated union of
  reconciliation steps
- [`ResourceDriver`](/bedrock/api/interfaces/ResourceDriver): the plugin
  contract
- [`DriverRegistry`](/bedrock/api/type-aliases/DriverRegistry): kind → driver
  dispatch table
- [`DeployError`](/bedrock/api/type-aliases/DeployError): stage-tagged deploy
  failure
- [`AggregateApplyError`](/bedrock/api/interfaces/AggregateApplyError):
  apply-stage failure batch
