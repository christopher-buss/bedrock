# @bedrock-rbx/core

## 0.5.6

### Patch Changes

- Update dependencies:
  - @aws-sdk/credential-provider-node: 3.973.0 → 3.973.5
  - @clack/prompts: 1.9.0 → 1.9.1

- Updated dependencies:
  - @bedrock-rbx/ocale@0.5.6

## 0.5.5

### Patch Changes

- Updated dependencies:
  - @bedrock-rbx/ocale@0.5.5

## 0.5.4

### Patch Changes

- Check the API key before the first place create: deploy sends the place create route a request with no template, which Roblox rejects without creating anything. A key without the `universe.place:write` scope fails the run before any Operation; an unexpected reply warns and the run goes on. A run that creates no place sends no check. Place Drivers gain an optional `probeCreate`.

- An Interrupt now stops a Deploy within the 5 s grace from the moment it takes the lock, not only during Apply. Reads and checks sent before Apply (the live check, icon reads, the universe owner check, the start place read, the key check, and the badge quota reads) get the request signal. No new read starts after the signal aborts, and a read in flight is aborted when the grace ends. The run then releases the lock and returns `interrupted` without writing State it did not change. Each Driver read and check takes an optional `ResourceReadContext` with that signal, and the built-in Drivers pass it to Open Cloud.

- `bedrock migrate` now carries Mantle's `experience.groupId` into the universe `groupId` instead of dropping it with a warning.

- Never create a second place for a tracked Key. Deploy writes State right after each place create, so a later failure or an interrupt keeps the new `placeId`. A place create that ends without a known result (a server error, a malformed success reply, a timeout, an abort, or a network error after the request may have left) is not retried: the run stops, tells you to import the place, and records the Key in `unconfirmedPaidCreates` (new optional `kind: "place"`), so later deploys refuse until you import it, give the entry a new Key, or remove the entry; the next deploy then clears the marker. Removing `placeId` from a deployed place keeps the same place, its ID moved into `outputs.placeId`; adding the tracked ID back is a no-op, and a different ID fails with a pointer to Import or a Key rename. Import now accepts a place left unlinked in another Environment, as a deploy there provisions it. Deploy now awaits `onCreated` and writes State for each create; a change another writer makes between those writes makes the deploy fail with `stateConflict` instead of overwriting it.

- Provision places that name no `placeId`: deploy creates the place from `templatePlaceId` (Roblox's Baseplate by default), applies its metadata and icon in the same run, and records the new ID in State as `outputs.placeId`. `IncompletePlaceEntryError` is deprecated and no longer returned.

- Deploy provisions a `universe` entry that names no `universeId`. It creates the universe from the `startPlace` entry's `templatePlaceId` (Baseplate by default), owned by `groupId` when declared, gives the root place to the `startPlace` entry, and records the new `universeId` and `rootPlaceId` in Outputs before any other Operation. A provisioned universe needs a `startPlace` that names a place entry in that Environment: validation rejects a `startPlace` that names none, and selecting an Environment that provisions its universe without `startPlace` fails with `incompleteUniverseEntry` naming `startPlace`, so other Environments of the config still deploy. `bedrock diff` reads a provisioned universe through the ID State records. Deploy refuses to create a universe while State tracks places but no universe. A `startPlace` entry that names no `placeId` always takes the universe's root place, also when the universe names its `universeId`: Deploy and `bedrock diff` bind it to the root place before the Diff and never create a second place. `UniverseOutputs` gains an optional `universeId`, `DeployError` gains `universeProvisionFailed`, a universe Driver gains an optional `createUniverse`, and `IncompleteUniverseEntryError.missingField` gains `"startPlace"`.

- Publish a provisioned place's file in the same deploy that creates it, over the template content. A codegen project creates the place before the build step, so the emitter sees the new `placeId`. When the publish fails, State keeps the `placeId` and the next deploy publishes without a second create. Drivers get an optional `onCreated` hook on `ResourceApplyContext` for this.

- Retire a provisioned place: rename it `[Retired] <Key>`, clear its description, set `serverSize` to 1 and remove its icon, then drop it from State. Open Cloud cannot delete a place, so the retire report says the place stays live on Roblox. The retire event carries `staysLive: true` for such a place.

- Retire a provisioned universe removed from config under `orphans: "retire"`: set it private, remove its experience icon and rename its root place `[Retired] <Key>`, then drop the universe and its root place from State. Open Cloud cannot delete a universe, so the retire report says the universe stays live on Roblox. Deploy refuses the retirement while config still declares a place State tracks, and keeps the universe in State while a place retirement fails, so the next run retries it. `bedrock diff` reads the universe State tracks to preview its retirement. Removing an adopted universe is still refused, by the preview too. `RetireOperation.current` can now hold a universe.

- Check the API key before the universe create: deploy sends the universe create route a request with no template, which Roblox rejects without creating anything. A key without `universe:write` fails the run before the create, and the message says the grant must cover all experiences; an unexpected reply warns and the run goes on. The universe Driver now implements the optional `probeCreate`, and `CreateKeyRejectedError` and `CreateKeyCheckInconclusiveEvent` take `resourceKind: "universe"`. A universe create that ends without a known result (a server error, a malformed reply, a connection reset after the send, a timeout or an abort) is not retried: the run stops, tells you to import the universe by naming its `universeId`, and records it in `unconfirmedPaidCreates` (new `kind: "universe"`), so later deploys refuse until the config names the ID; a deploy whose config names no universe keeps the record. An interrupt or a later failure after the create keeps the new `universeId` and `rootPlaceId` in State. Removing `universeId` from a deployed universe keeps the same universe, its ID moved into `outputs.universeId`; naming the tracked ID again is a no-op, and a different ID on a provisioned universe fails with a pointer to Import.

- Add an optional `groupId` to the universe entry, at the root or per Environment. When it is set, each Deploy reads the live universe owner and fails before any Operation if another group or a user owns the universe. Bedrock never writes `groupId` to Roblox. Universe Drivers gain an optional `readOwner` method for this check.

- Updated dependencies:
  - @bedrock-rbx/ocale@0.5.4

## 0.5.3

### Patch Changes

- `bedrock import` adopts the unmanaged fields of the tracked universe and places, such as icons set on the Creator Hub, and saves downloaded icons under `.bedrock/assets/`.

- `bedrock import` takes `--kind <kinds>` (comma-separated: `game-pass`, `developer-product`, `badge`, `place`, `universe`) and then reads only those kinds, in the source Environment and in the other Environments it links to, so an API key needs only their scopes. Without `universe`, `place` does not read the universe, so the picker does not mark the root place. When a live read is refused for a missing scope, `import`, `diff` and `deploy` now name the scope and where to grant it, and `import` points to `--kind`.

- Updated dependencies:
  - @bedrock-rbx/ocale@0.5.3

## 0.5.2

### Patch Changes

- The live check reads the **Experience icon** off the universe's start place and each **Place icon** off its place. An icon changed or removed outside bedrock shows as an out-of-band `icon` edit in the diff preview, and the next deploy sets the recorded image again without an upload or a place publish. An icon the credential cannot read is left unchecked, and the deploy goes on.

  When no icon image is recorded yet, a deploy downloads the live icon and keeps it, without an upload, when its bytes match the declared file. A different live icon, or one that cannot be read or downloaded (such as with an OAuth token that lacks `legacy-asset:manage`), is replaced by an upload of the declared file.

  A place that stops declaring `icon`, including a place that becomes the start place of a universe that declares one, stops recording its icon, so the live check no longer reports or restores it. The deploy makes no Open Cloud call and no place publish for it.

- A redacted place that declares `icon` uploads the embedded redacted placeholder in place of the declared file. `RedactedPlaceOverride` gains `icon` in TypeScript and Luau, so `redacted: { icon: { "en-us": path } }` uploads your own placeholder instead, and an environment's `redacted.icon` now reaches the places it redacts too. A redacted place without `icon` keeps its live icon unmanaged, and `icon: none` still removes it.

- A config can declare an **Experience icon** with `universe.icon: { "en-us": path }` in TypeScript and Luau. A deploy uploads the image as the universe owner and sets it on the universe's live start place. Universe outputs record `iconAssetIds` and `iconStartPlaceId`. Bedrock uploads again only when the file changes, and sets the recorded image on a new start place without an upload when the start place changes. `icon: none` removes the icon; an omitted `icon` leaves it unmanaged. An upload that moderation is still reviewing emits one `iconPendingModeration` event, and the deploy succeeds. `createUniverseDriver` takes an optional `icon: { assets, readFile }`, which a config that declares `universe.icon` needs.

- A config can declare a **Place icon** with `places.<key>.icon: { "en-us": path }` in TypeScript and Luau. A deploy uploads the image as the universe owner and sets it on that place, and place outputs record `iconAssetIds`. Bedrock uploads again only when the file changes. `icon: none` removes the icon; an omitted `icon` leaves it unmanaged. When `universe.icon` is set, including to `none`, the deploy does not write an icon to the live start place and emits a `startPlaceFieldSkipped` warning with `field: "icon"` naming the place key; a former start place gets its own icon back on the next deploy. An upload that moderation is still reviewing emits one `iconPendingModeration` event with `resourceKind: "place"`, and the deploy succeeds. `createPlaceDriver` takes an optional `icon: { assets, universes }`, which a place that declares `icon` needs.

- Update dependencies:
  - arktype: 2.2.9 → 2.2.10
  - vitest: 5.1.0 → 5.1.1

- `icon: none` now removes an icon that was set outside bedrock, also when bedrock never recorded an icon for the place or universe. The live check reports the live icon as an out-of-band `icon` edit, and the next deploy finds no icon and plans nothing.

- The Mantle migrator now folds `experienceIcon_singleton` into `universe.icon` instead of reporting it as `blocked`. The migrated state records the icon asset ID, the icon file hash and the start place that holds the icon, so the first deploy after migration does no upload.

- When a config sets `universe.displayName` and a `displayName` on the universe's start place, the universe value now goes live. The deploy does not write the start place's `displayName` and emits a `startPlaceFieldSkipped` warning naming the place key. `bedrock diff` and `previewDiff` apply the same rule: they plan no `displayName` update on the start place and report the skipped field in `startPlaceFieldSkips`. Other places keep their own `displayName`, and a former start place gets its own `displayName` back on the next deploy.

- Updated dependencies:
  - @bedrock-rbx/ocale@0.5.2

## 0.5.1

### Patch Changes

- `buildDefaultRegistry` accepts an optional `httpClient` that sends every Open Cloud request its clients make. Icon downloads from the CDN still use the global `fetch`.

- Updated dependencies:
  - @bedrock-rbx/ocale@0.5.1

## 0.5.0

### Minor Changes

- **Breaking:** `deploy` and `provision` now check live state by default and revert edits made outside bedrock. When an Open Cloud credential is available, they read each tracked resource from Roblox before they plan, and a managed field that differs from saved State is restored to config. A failed live read now stops the run before any write. Pass `--no-live` (or `live: false`) to keep the old behaviour of comparing against saved State only, `--live` (or `live: true`) to require the check, and `--fail-on-out-of-band-edit` (or `failOnOutOfBandEdit: true`) to refuse instead of reverting. Progress and summaries count reverts separately, and `ProgressEvent` gains a `liveCheck` member.

- **Breaking:** A deploy whose developer-product name Roblox's text filter changes (for example to `####`) now fails with a `moderatedName` apply error that shows the submitted and stored names. Before, it succeeded and recorded the submitted name. Choose a name the filter accepts. State keeps the product ID and the stored name, and other resources in the deploy still apply.

- **Breaking:** `deploy` and `diff` now stop before any write when a planned game pass, developer product or badge create has the name of a live item that no Key tracks. Before, the deploy created a duplicate. The run prints the `importId` line that takes the item over: add it to the Environment's overlay entry and run again. With `live: false` (`--no-live`) there is no live list, so the guard does not run.

- **Breaking:** Developer products no longer refuse a deploy that removes `icon`; the live icon stays. The `iconRemovalRejected` error variant and the `ResourceKindModule.assertReconcilable` hook are removed.

### Patch Changes

- Read tracked badges during the live check, including disabled badges, and restore their managed fields on deploy.

- Stop paying for badge creates after a payment error. After Roblox refuses a paid badge create for insufficient funds or a missing group spend permission, or answers it with a server error, the deploy sends no further paid create. Each badge it did not pay for fails with a `BadgePaymentStoppedError` that names the cause, or is deferred where the Environment allows Deferred creates. A paid create answered with a server error fails with an `UnconfirmedPaidCreateError`, and the report says it may have completed and charged.

- Show the Robux cost of badge creates beyond the free badge quota. In an Environment with a `spendLimit`, `bedrock diff` reports the paid creates, the price, the total, and the limit; `bedrock diff --allow-spend` previews the Deploy as run with spend approval. A Deploy without spend approval that is refused or defers badge creates names the Robux needed and that `--allow-spend` pays. The refusal, the `badgeCreatesDeferred` event, and the diff preview carry the figures as `spendQuote`.

- Badge creates now send a payment source from the universe owner, so creates work on user-owned universes. `createBadgeDriver` now requires a `universes` client.

- Write import entries into a YAML, JSON, TypeScript or JavaScript config file in place where the location is a literal, and return paste text for every other location. In YAML, only block mappings are edited in place; flow mappings and sequences, anchors, aliases, tags and block scalars return paste text.

- Save State when a deploy is stopped. `deploy()`, `provision()` and `publish()` accept a `signal: AbortSignal`. When it aborts, no new Operation starts, requests in flight get 5 s to finish and are then aborted, and the run writes State with the creates that finished and releases the lock. A new optional `interruptGraceEnd: AbortSignal` ends that 5 s wait at once when it aborts. The CLI aborts the signal on the first SIGINT or SIGTERM, ends the 5 s wait at once on a second one, and exits with code 130 or 143. When a `.bedrock/<command>.ts` override runs, the CLI sends each SIGINT and SIGTERM on to the override process and exits as that process does. A `.bedrock/build.ts` child also gets each signal; a custom `Spawner` gets the signals through the new optional `SpawnInvocation.signals`. Each game pass, developer product and badge create request now times out after 120 s and goes to create recovery. No paid badge create is sent after the Interrupt begins, even one that was being prepared; a Driver reads the new optional `ResourceApplyContext.stop` for this. A paid badge create that was aborted or timed out is recorded as an Unconfirmed paid create. Retirements also get the Interrupt signal: `ResourceDriver.retire` takes a new optional `context` with the request `signal`, and the built-in Drivers pass it on. `ResourceDriver.setVisibility` takes the same optional `context`; a private visibility change that has not started when the Interrupt begins is not sent and is reported as `interrupted`. A fused deploy interrupted during its provision stage starts no build and returns the new `interrupted` `DeployError`. A new `interrupted` `ApplyError` names each Operation that did not start.

- Recover a game pass, developer product or badge create that Roblox completed but answered with a 5xx, a network failure or a timeout. When exactly one new item with the desired name appears since the live check, deploy records it and reports `create recovered`. Adds the `createRecovered` progress event.

- Add `bedrock import`, which writes config entries and `importId` lines for live game passes, developer products and badges, with their stored icons downloaded into the repository. The import plan behind it is exported as `planImport`.

- Import an existing game pass into an Environment with `importId` on its overlay entry.

- `bedrock import` now links each imported Key in every other Environment. After the Key screens, one link screen per Environment suggests the live item with the same name (the display-name prefix is removed before the names are compared), lets you pick another item by hand, or leaves the Key unlinked so the next deploy creates it there. The summary shows each field where a linked item differs from config; the next deploy applies the config values. A link writes only an `importId` line on that Environment's overlay. An item that no other Environment can link to is shown as not importable yet. With `--yes`, `--link auto` links each `--select` item by name and `--link none` (the default) links nothing. `planImport` takes the other Environments' live lists as `linkLive` and the chosen links as `ImportSelection.links`, and returns `links` with the candidates and their field differences.

- `bedrock import` without `--yes` now shows the live items of the Environment in a tree grouped by Kind. Select untracked items to import them, clear tracked items to write `retired: "untrack"`, edit the suggested Keys, then confirm. Nothing is written before you confirm. `planImport` takes the items to stop tracking as `untrack`.

- `bedrock import` now imports places. The place Driver gains `list`, which reads every place of the universe with its display name, description and server size. `planImport` lists places (kind `place`, new type `ImportItemKind`) and marks the universe's root place with `root: true`. A selected place writes a root `places` entry with its live display name (without the source Environment's display-name prefix), description and server size, and no `filePath`, plus a `placeId` line on each linked Environment's overlay (new config edit `declarePlaceId`). Places link across Environments like other Kinds; a linked place's display name is compared with that Environment's prefix. A place must be linked in every other Environment, because a place entry needs a `placeId` in each one; otherwise it is refused with `placeNotLinked`. The picker shows a "Places" group with the root place marked, and `--select place:<id>` selects a place. The universe Driver's `read` now reports `outputs.rootPlaceId`, so the live check also refreshes the recorded root place ID. The next `deploy` (and `diff`) adopts each config-only place that State does not track yet: it reads the place by its `placeId` and records it as an import, so it publishes nothing and changes only the metadata that config sets differently.

- Import an existing developer product or badge into an Environment with `importId` on its overlay entry.

- `bedrock import` respects redaction. A link in a redacted Environment compares the live item with the placeholders that Environment deploys, not the real values, so a linked item that holds the placeholders shows no difference. An item of a redacted source Environment whose name is a redaction placeholder is refused (reason `placeholder`): give it its real name on Roblox, then import it. Items of a redacted source Environment carry `ImportItem.redacted`, and the summary warns that the next deploy there replaces their live values with placeholders.

- Badge and game pass entries may omit `icon`. A create with no icon sends no image, and Roblox gives the item its default icon. `CreateBadgeParameters.icon` is now optional.

- Read developer products from Roblox during live checks to report and revert out-of-band changes to names, descriptions, prices, sale status, and managed pricing.

- Read tracked game passes from Roblox during diff previews and report out-of-band edits separately from config drift, including missing resources and skipped kinds.

- Check managed universe settings and place metadata against Roblox, report out-of-band edits and missing resources, and revert metadata without publishing unchanged place files.

- An Environment can set `paymentSource: "user"` so the API key owner pays for Paid badge creates with personal Robux, also on a group-owned universe. Without it, the universe owner pays: the user for a user-owned universe, group funds for a group-owned one.

- Hold back a badge create that a failed paid create may already have made. When a paid badge create gets a server error, the deploy records it as unconfirmed in State. A later deploy sends no create for that badge: it adopts the one live badge with the same name, or refuses the deploy (or skips the create where the Environment allows Deferred creates) until the badge is imported or `bedrock deploy --confirm-no-badge <key>` confirms that no badge exists. `bedrock diff` lists the held creates.

- Update dependencies:
  - oxc-parser: 0.154.0 → 0.158.0

- In an Environment with both `spendLimit` and `allowDeferredCreates: true`, a badge shortfall the Spend limit cannot fully cover no longer refuses the Deploy. With `allowSpend: true`, Bedrock pays for the creates beyond the free badge quota up to the limit, in Key order, and the rest become Deferred creates that the next Deploy tries again. A create Roblox refuses for cost that the limit can no longer pay for is deferred too.

- Expose Driver Live state contracts, per-field comparison, and immutable State refresh for library hosts.

- When the free badge quota cannot be read, a Deploy with spend approval and a `spendLimit` now continues if paying for every badge create fits the limit. Badge creates then run one at a time, each sent free first and paid only on a cost refusal. If paying for every create does not fit, the Deploy is refused before any operation and the refusal names the Robux needed. With `allowDeferredCreates`, creates the limit cannot pay for become Deferred creates.

- Verify redacted environments against their configured placeholders during live checks, keeping config drift distinct from edits made outside bedrock.

- Update dependencies:
  - @clack/prompts: 1.8.1 → 1.9.0

- Report when `importId` and `iconBaseline` lines can be removed: after each `diff` and `deploy`, the temporary-declaration report lists the Environment that still needs them until its State holds the imported Key.

- Find replaced source-language icons during live checks and restore the effective local icon on deploy, including redacted placeholders, without changing saved file hashes.

- Pay for badge creates beyond the free badge quota. An Environment can set `spendLimit` (Robux), and a Deploy run with `allowSpend: true` (`bedrock deploy --allow-spend`) pays the live badge creation price for the creates the free quota does not cover, as long as the total fits the limit. Every create is sent free first, so a free create is never paid for. A Deploy whose shortfall the limit cannot cover is refused before any operation, and the refusal names the Robux needed and the limit. The Deploy result carries `paidCreates` and `robuxSpent`.

- Reject state files whose resource keys or outputs are not safe to write into generated Luau, and have the default emitter refuse non-numeric outputs and escape unsafe keys.

- Updated dependencies:
  - @bedrock-rbx/ocale@0.5.0

## 0.4.0

### Minor Changes

- Accept a `credential` option on `deploy`, `provision`, `publish` and `buildDefaultRegistry`. The default registry builds every Open Cloud client from it and does not read `BEDROCK_API_KEY`. `credential` and `registry` are mutually exclusive. `DeployOptions`, `ProvisionOptions` and `PublishOptions` are now type aliases, so `interface X extends DeployOptions` no longer compiles; use `type X = DeployOptions & { ... }`.

- Remove the `apiKey` client and request option. Pass `credential: { kind: "apiKey", apiKey }` instead; `credential` is now required on client options. Custom transports read `RequestConfig.credential`, which replaces `RequestConfig.apiKey`.

- Reject `isRegionalPricingEnabled` and `storePageEnabled` on developer products. Roblox retired both fields on 2026-07-20: managed pricing replaces regional pricing, and Shop listing replaces the external store page. A config that still declares either field now fails validation with a message that names the replacement. Delete the field from your config. Bedrock no longer sends either field to Roblox, and no longer sends a follow-up update after it creates a product. State written by an earlier release still loads; Bedrock drops the retired fields from it the next time it saves state.

- Add `none` (written `"$none"` in YAML, JSON and Luau) to turn a field off. It works on a game pass or developer product `price`, the universe `privateServerPriceRobux`, and each universe social link, at the root and in an environment overlay. An overlay now merges by key: a field it omits keeps the root value, and `none` turns the field off in that environment only. Breaking: a resource field set to `null` or `undefined` now fails the load, in the main file and in every `extends` layer, and the `Redacted*Override` types no longer accept `undefined` on a field. A root universe config that cleared `privateServerPriceRobux` or a social link with `undefined` must write `none` instead. A text field whose value is literally `$none` now fails validation. `ResourceEntryByKind` (`gamePass`, `developerProduct`, `universe`) and `ResolvedUniverseEntry` now carry the post-merge shapes: they hold no `none`, and an optional field may be `undefined`.

- Reject unresolved orphan state before diff, provision, publish, or deploy applies any operation. This is breaking for existing projects whose state contains resources absent from config. Restore each old key with `retired: "untrack"` to stop managing it without changing the live Roblox resource, use `retired: true` to retire it, or declare `movedFrom` on a renamed entry to preserve its Roblox ID. Removing a managed universe remains unavailable.

- Retire game passes with `retired: true`: hide metadata and replace stored locale icons before dropping state. Failed retirements retain state for retry. Resource drivers and kind modules must explicitly support or refuse retirement.

- Add Luau types and checked authoring for every resource kind, including nested
  entries, unknown keys, state backends, and universe identity placement.
  `Config<Actual>` and `EnvironmentEntry<Actual>` now require results from
  `defineConfig(value)` and `defineEnvironment(value)`; raw annotations cannot
  bypass validation. Use `bedrock.none` and `bedrock.gistBackend` for singleton
  values in generic factory calls. The existing string wire values are unchanged.

- Support exclusive `retired: "untrack"` resource markers to drop persisted state without changing live Roblox items. The public Operation union includes a current-bearing untrack variant; universe markers are refused.

### Patch Changes

- Complete game-pass and developer-product entry fields in the editor inside `defineConfig`, for the object, function, and async function forms.

- An `UnexpectedResponseError` from an ocale client now ends its message with a line that links to a prefilled ocale bug report. The link is also on the new `reportUrl` property. It holds the message, status, failing call and response headers, but not the body. Set `reportHint: false` on the client options to leave the line out, for example when your tool renders its own failure output. The bedrock CLI ends an unexpected-response failure with the same link.

- Add `bedrock setup`, which writes the `@bedrock/config` Luau types to `.bedrock/config.luau` and adds an `@bedrock` alias to `.luaurc`, so `bedrock.config.luau` files get editor type checking.

- Set `allowDeferredCreates: true` on an Environment to create as many badges as the free badge quota allows, in Key order, and leave the rest as deferred creates for a later Deploy instead of refusing it.

- Report deferred badge creates and their quota reset time when a later deploy stage fails, and expose those deferred creates on every deploy error.

- **Breaking:** a response body that a resource parser rejects now returns `UnexpectedResponseError` instead of `ApiError`. The new class extends `OpenCloudError`, not `ApiError`, so `instanceof ApiError` no longer matches a malformed response; branch on `UnexpectedResponseError` instead. It carries the raw body in `details`, the `statusCode`, and the request `method`, `url`, and allowlisted `responseHeaders`, so a consumer can tell a likely ocale bug apart from an API rejection.

  The bedrock game-pass and universe drivers also return `UnexpectedResponseError`, not `ApiError`, when a response lacks `iconAssetId` or `rootPlaceId`. The bedrock CLI shows the body, the failing call, and the response headers for an `UnexpectedResponseError`, as it does for an `ApiError`.

- Migrate Mantle badges into bedrock config and state.

- Developer product `iconImageAssetId` output now updates after an icon re-upload.

- Declare badges under a `badges` collection: `bedrock deploy` creates each badge without spending Robux and records its `badgeId` and `iconImageId` for codegen.

- Allow managed pricing on developer products and game passes, validate required prices, and detect managed-pricing drift.

- Stop the apply summary claiming success when operations failed: it now reads `Failed in Xs: ...` and renders as an error.

- In an Environment with `allowDeferredCreates: true`, a free badge quota that cannot be read no longer stops `bedrock deploy`: badge creates run one at a time in key order, and once Roblox refuses one for cost, it and every later badge become deferred creates without sending a request.

- A `stateWriteFailed` error now carries `applyFailure` with the failed resource keys and causes when Apply also failed.

- `bedrock setup` takes `--alias <name>` and `--types-path <path>` and remembers them for later runs, moving its own alias when the types path changes. `--types-path` must be a relative path to a file named `config.luau`, and a leading `@` on `--alias` is dropped. When `.luaurc` already uses the alias for something else, setup tells you to pass `--alias`.

- Add a `--verbose` flag (or `BEDROCK_VERBOSE=1`) that follows each failure with its earlier retry attempts, stacks, and cause chain. Failure lines for retried requests now say how many earlier attempts failed.

- `bedrock setup` adds its alias to an existing `.config.luau` instead of creating a `.luaurc` beside it, refuses a project holding both files, and prints the entry to add when the file is not a literal table. The types check also warns when the `.config.luau` alias is missing or points elsewhere.

- Typed Luau configs accept plain string literals in the top-level `universe` and `state` of `defineConfig` and `defineEnvironment`, such as `visibility = "private"` and `backend = "gist"`, without a `:: "private"` cast. Literals inside collections, such as `passes` entries and `environments` overlays, still need `bedrock.none` or a `::` cast.

- Put a game pass with a price on sale when it is created. Before, it stayed off-sale until a later deploy changed the pass.

- Preserve Roblox resource IDs when renaming game pass, developer product, or place keys with `movedFrom` on the root config entry, and recognize place renames by their existing place ID. Persist renamed state and bookkeeping even when no live update is needed; reject conflicting or cross-kind renames before reconciliation.

- An `applyFailed` error now carries `codegenFailure` when Codegen fails after a partial Apply, and the CLI reports that failure through a new `codegenFailed` progress event.

- Support `retired: true` for developer products: rename them with Mantle's UTC deprecated name, clear the description, take them off sale, and replace the recorded icon with the placeholder before dropping state. Failed retirement retains state for retry. Icon-removal errors now point to explicit retirement.

- Retire non-root places with `retired: true`: replace the display name, clear the description, and reduce server size to one before dropping state. Refuse root-place retirement and retirement of a place still adopted by another config entry. Add `PlacesClient.get` to read place metadata.

- Add the opt-in `orphans: "retire"` policy to retire resources removed from config after resolving renames. The default remains `"error"`; universe removal and root-place retirement remain protected.

- Explain why a deploy fails when the universe already has the maximum number of game passes on sale, naming the game pass and how to fix it. The rejection is reported as the new `GamePassOnSaleLimitError`.

- Keep codegen reads and unresolved visibility outcomes scoped to their own environment.

- Update runtime dependencies (`@clack/prompts`, `arktype`, `exsolve`, and the AWS SDK clients used by the S3 state backend) to their latest patch and minor releases.

- With an OAuth credential, deploy and publish fail with credentialNotSupported before the first write when the run would publish a place.

- Add `bedrock setup --check`, which writes nothing and exits non-zero when `.bedrock/config.luau` is stale or missing, for pre-commit hooks and CI gates.

- Every `bedrock` command except `setup` now prints a stderr warning when `.bedrock/config.luau` differs from the Luau types the running bedrock version ships, naming `bedrock setup` as the fix. The command still runs. Set `BEDROCK_SKIP_TYPES_CHECK=1` to skip the check.

- Report the persisted status of retired and movedFrom declarations across every environment after diff and deploy. Identify declarations safe to drop, environments still holding the old identity, and environments whose state could not be read.

- Add declarative `universe.visibility: "public" | "private"`, with private-first
  and public-last ordering, durable transition recovery, and Mantle activation
  migration. Public activation waits for successful deployment work, including
  matching provision and place publishing in split pipelines. Omission leaves
  visibility unmanaged; declaring it again after an omitted run reconciles it.

  Return independent declarative configuration data across repeated loads while
  preserving opaque plugin options and callbacks. Support opaque backend options
  during visibility preparation.

- Report failed state lock releases through progress warnings and caller metadata while preserving reconcile outcomes and recovery data.

- Updated dependencies:
  - @bedrock-rbx/ocale@0.4.0

## 0.3.4

### Patch Changes

- Publish standalone `bedrock` binaries on each GitHub Release so Rokit can install the CLI without a JavaScript runtime. The binary runs `.bedrock/*.ts` overrides on the Bun runtime it embeds.

- Attach the standalone `bedrock` binaries to each GitHub Release so `rokit add` can install them. The `0.3.4-beta.0` release shipped without them.

- Updated dependencies:
  - @bedrock-rbx/ocale@0.3.4

## 0.3.4-beta.1

### Patch Changes

- Attach the standalone `bedrock` binaries to each GitHub Release so `rokit add` can install them. The `0.3.4-beta.0` release shipped without them.

- Updated dependencies:
  - @bedrock-rbx/ocale@0.3.4-beta.1

## 0.3.4-beta.0

### Patch Changes

- Publish standalone `bedrock` binaries on each GitHub Release so Rokit can install the CLI without a JavaScript runtime. The binary runs `.bedrock/*.ts` overrides on the Bun runtime it embeds.

- Updated dependencies:
  - @bedrock-rbx/ocale@0.3.4-beta.0

## 0.3.3

### Patch Changes

- Updated dependencies:
  - @bedrock-rbx/ocale@0.3.3

## 0.3.2

### Patch Changes

- Updated dependencies:
  - @bedrock-rbx/ocale@0.3.2

## 0.3.1

### Patch Changes

- Updated dependencies:
  - @bedrock-rbx/ocale@0.3.1

## 0.3.0

### Minor Changes

- Manage a place's configuration without uploading a place file. `filePath` on a
  `places` entry is now optional; an entry that omits it is reconciled through the
  metadata PATCH alone, publishes no version, and needs no build step.

### Patch Changes

- Updated dependencies:
  - @bedrock-rbx/ocale@0.3.0

## 0.2.3

### Patch Changes

- Accept a plugin object in the config's `plugins` list, alongside the module specifiers it already took. A config authored in TypeScript can import the plugin and list it directly, which types the `state` block from what that plugin declares: `import { bedrockS3Plugin } from "@bedrock-rbx/state-s3"` then `plugins: [bedrockS3Plugin]` completes `bucket`, `region`, and every other key the backend declares, and rejects a misspelled key, a missing required key, or a `backend` that no listed plugin claims at compile time rather than at deploy time. The union closes around the built-in backend and the ones the listed plugins declare; listing a plugin by specifier leaves the block open as before, which is what the YAML, JSON, and Luau formats get. `BedrockPlugin` now requires a `name`, which is how a diagnostic refers to a plugin the config listed no specifier for, and `loadConfig` resolves every entry to the name of the plugin that loaded.

- Fix `bedrock state move` rejecting every invocation with `invalid value for flag '--to-<key>'`. The `--to-<key>` placeholder registered for the help output reached the parser as a real flag holding no value, and the coordinate scan refused it before reading `--to-bucket` or any other coordinate, so no move could run. A flag nothing supplied is now skipped.

- Updated dependencies:
  - @bedrock-rbx/ocale@0.2.3

## 0.2.2

### Patch Changes

- add a bedrock state move command that relocates an environment's state onto another backend

- Updated dependencies:
  - @bedrock-rbx/ocale@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies:
  - @bedrock-rbx/ocale@0.2.1

## 0.2.0

### Minor Changes

- Make the **State** write conditional on the **State** that was read. `StatePort.read` now returns a `StateRecord` carrying the **State** it found under `state` and, under `version`, the `StateVersion` naming that exact record: `{ kind: "present", token }` for a record that existed, `{ kind: "absent" }` for an **Environment** a versioned **Backend** has never had deployed. `StatePort.write` takes that version as an optional second argument and fails with a `stateConflict` rather than overwriting a record that moved in between, including the case where a record appeared after a read that found none.

  This is the fencing token, and it is what a **Hold** cannot give on its own: a run whose hold has lapsed still has its write refused rather than silently landing. A conflict surfaces through the existing `stateWriteFailed` path, so the resources that were applied but never recorded reach the operator along with the unsaved snapshot and the `bedrock state push` recovery command; it is never retried into an overwrite.

  A **Backend** whose store has no version primitive carries no `version`, which makes its writes unconditional. The builtin gist **Backend** does exactly that and is otherwise unchanged.

  The pairings no store can observe are not expressible: `StateRecord` is a union, so **State** cannot be reported alongside a version saying no record existed, and a present version cannot name a record that carried no **State**. The first would fence the next write as a first **Deploy** against an **Environment** already deployed; the second would reconcile from an empty snapshot and re-create every resource.

  `parseStateContents` is now exported for a **Backend** that has already read the bytes. It yields the **State** itself, where `parseStateFile`'s absent-file arm widens it back to optional.

  A `StatePort` implementation must now return `{ state, version }` (or `{}`) from `read` rather than the **State** itself, and a caller reading through the port reaches the snapshot at `read.data.state`. A `write` that ignores its second argument keeps overwriting as before.

- Make a plugin-declared state **Backend** usable end to end. A `StateBackendDeclaration` now carries `createPort`, the builder for the adapter its schema describes, so a `state.backend` naming a loaded plugin constructs through that plugin instead of returning `unsupportedBackend`; the builder returns a `Result`, and its refusal reaches the user as a `pluginStateBackend` failure naming the plugin and carrying its payload untouched. The registry the config load produced travels with the config it validated, so naming a plugin under `plugins` is all a CLI user needs; a programmatic caller passing a pre-loaded `config` names the same registry through the new `opts.plugins`, and `opts.statePort` is unchanged. `loadProjectAsync` is the loader that returns both halves.

  `StateError` widens into a discriminated union, and `DeployError` and `PreviewDiffError` gain a `pluginStateBackend` arm, so an exhaustive `switch` over either needs a new case. `stateNotFound`, `stateAccessDenied`, and `stateConflict` are conditions any backend has and render identically whichever produced them; `pluginStateBackend` carries a plugin's own opaque detail. The original `stateError` arm is unchanged, so every existing consumer keeps narrowing on the same discriminator.

  `bedrock migrate` gains plugin backends as targets. A plugin declares the fields to ask for as data (label, placeholder, validation message, order, and a condition read against the answers already given) and core renders them, so a plugin backend looks like a builtin in the picker and the prompt port stays private. The emitted config records both the answered `state` block and the `plugins` entry that makes it resolve. A plugin may also declare `migrateSource`, supplying the bytes of the previous tool's state from coordinates only it understands while core keeps parsing the foreign format.

- Add an optional **State lock port** beside the **State port**, so a **Deploy** can take exclusion on one **Environment** instead of detecting a conflict at write time. A `StateLockPort` grants a hold through `acquire(environment)` and gives it up through the hold's `release()`. `deploy`, `provision`, and `publish` take the hold before any **Driver** runs and give it up once the **State** write has been attempted, on success and on failure paths alike, because a write that failed after apply is exactly when the operator needs to run again. A hold that cannot be given up never replaces the deploy's own result, so the failure carrying resources that were applied but not recorded reaches the caller intact.

  Locking is a declared capability. A `StateBackendDeclaration` claims it by supplying `createLockPort`; omitting it declares a **Backend** that does not lock, which is still a valid **Backend** and deploys exactly as before. The builtin gist **Backend** declares none. `stateLockingCapabilityOf` reports the exclusion a resolved `state` block provides, so the guarantee in force is visible when a user chooses where **State** lives rather than discovered during an incident. `buildStateBackend` resolves both of a **Backend**'s ports together; `buildStatePort` is unchanged.

  `DeployError` gains a `lockAcquireFailed` arm, so an exhaustive `switch` over it needs a new case. A deploy that returns it applied no **Operation** at all.

- Turn locking on by default wherever the resolved **Backend** offers it, so concurrent deploys of one **Environment** are held apart without the operator having read about locking at all. A project that serializes its deploys some other way writes `state.locking: false`, which is a `state` key core owns whatever the **Backend** is; a **Backend** that offers no exclusion is unaffected by it. A deploy running without a hold because the config turned locking off says so on every run, through the new `stateLockDisabled` **Progress port** event, rather than running unprotected in silence. `buildStateBackend` now reports the exclusion in force alongside the ports, as `"exclusive"`, `"disabled"`, or `"none"`, and `stateLockingCapabilityOf` reports `"disabled"` for a **Backend** whose locking the config turned off, so an exhaustive `switch` over `StateLockingCapability` needs a new arm. The lock port itself is built wherever the **Backend** declares one, turned off or not: what the config decides is whether a **Deploy** takes a hold, and a hold an earlier run left behind still has to be reachable to be taken away.

  `StateLockPort` gains two members a locking **Backend** must implement: `inspect(environment)` reports who holds an **Environment** without taking a hold, and `forceRelease(environment)` takes a hold away whoever holds it and names who was displaced. Both are required rather than optional, because locking whose holds cannot be inspected or taken away turns a killed deploy into an unrecoverable **Environment**.

  `previewDiffAsync` asks who holds the **Environment** and reports it as `concurrentHold`, and never takes a hold of its own: `read` does not write, so a preview queues behind nothing, and a preview that raced a deploy says its answer may already be out of date instead of reading as settled. A lock store that could not be asked is reported as `holdUnknown` rather than as an **Environment** nobody holds, and never fails the preview. `bedrock diff` renders both.

  The new `forceReleaseStateLockAsync`, and the `bedrock state unlock --env <name>` command over it, take one **Environment**'s hold away, including where the config turned locking off. The command says what that does before doing it and names the run it displaced. Displacing a holder is safe because the **State** write is guarded on the record that was read: a displaced run that kept going fails its own write rather than overwriting whatever ran next.

### Patch Changes

- Name the failing call on a permission failure. The line reads `HTTP 403 on developer-products.create (POST https://apis.roblox.com/... after 1.2s): missing required scope ...`, with the method, url, and elapsed time ahead of the credentials link. It also carries the response body and the escalation headers, which every other API failure already showed and this one alone left out.

  Reporting a universe as not found says which call failed. The 404 was replaced with Bedrock's own adoption message and lost the request along with it, so the failure that names a config key could not name the call behind it. The API's error is now kept as the cause.

- Retry a **State** write to a gist that GitHub throttled, when GitHub says how long to wait. A 403 carrying `Retry-After` is a condition that clears on a clock the caller can sit out, but the gist **Backend** treated it the same as a refused credential and gave up on the first answer, failing the whole **Deploy** over a write a second attempt would have landed. That wait is now sat out in full, once per attempt, up to thirty seconds. A throttle naming longer than that, one naming a wait of zero or less, one naming an absolute date instead of a count of seconds, and a 403 reporting the hourly budget spent are all reported rather than retried: none of them clears inside a run, and re-sending only spends more of the budget the next run needs. A 403 carrying no rate-limit headers is still a refused credential and still fails on the first answer. The statuses that were already retried keep their jittered backoff.

  The reason a throttle is reported with now carries GitHub's own message. The primary hourly budget and the secondary content-creation throttle answer with the same status and the same headers, so `rate limited (403)` alone left no way to tell which limit was reached, or what to change to stop reaching it; only the body says which.

- Complete the **Migrate descriptor**: a `StateBackendMigrateSource` may now declare `toStateConfig`, which translates the coordinates it fetched the previous tool's state from into the `state` keys bedrock records for that **Backend**. When a user fetches through a plugin **Backend** and then migrates onto that same **Backend**, the translated block is what the emitted config carries, so the bucket the foreign state lived in is named once rather than answered again under `migratePrompts`. Declaring it is optional: a **Backend** without a translation, or a migration onto a different **Backend**, asks its `migratePrompts` exactly as before.

- Add an optional top-level `plugins` field to the project config: a list of module specifiers that `loadConfig` imports before validating the rest of the config. Specifiers resolve from the directory holding the config file, so a package name finds a plugin the project installed and a relative path finds one kept alongside the config. A specifier that does not resolve, throws while evaluating, or exports no plugin fails the load with a `pluginLoadFailed` error carrying the specifier, a `PluginLoadFailureReason`, and the underlying message, so a broken install surfaces at config load rather than after a deploy has already changed things on Roblox. Omitting `plugins` behaves exactly as before.

- Let a plugin declare a state **Backend**: a `BedrockPlugin` default-exports `stateBackends`, each entry claiming a `state.backend` name and supplying an arktype schema fragment for that backend's own `state` keys. With such a plugin listed under `plugins`, `state: { backend: "s3", bucket: "my-bucket" }` validates, while a key neither the plugin nor core declared is still rejected and a bad value for a plugin's own key is attributed to that field. Backend names resolve to exactly one declaration: a name claimed by two loaded plugins, or by a plugin and a builtin, fails the config load with a `stateBackendConflict` error naming both module specifiers, so installing a package cannot silently redirect where state lives. `createConfigValidator` compiles a validator for a given set of plugin declarations; `validateConfig` keeps its signature as the validator for core's own backends.

- A migrate prompt field the user skips now records no answer, so an optional `state` key stays out of the block a **Backend** is built from rather than reaching its schema as an empty string. An answer holding nothing but whitespace counts as skipped, on the same terms a required field's own validation rejects one.

  `StateBackendMigrateSource.readBytes` is now handed the `fetch` seam a **Backend**'s builder already receives, so a plugin fetching another tool's state over HTTP routes through the transport its caller injected and its tests drive it against a fake one. The seam is optional, and a reader falls back to the runtime's own `fetch` exactly as an adapter does.

- Surface a state lock **Lease** the **Backend** could not keep. `StateLockAcquireOptions` gains an optional `onLeaseLost`, which a locking **Backend** calls when it can no longer keep the lease on the hold a **Deploy** is running under, and `deploy` reports that through the **Progress port** as a new `stateLockLeaseLost` event the CLI renders as an error. A run whose hold is gone carried on silently before, and the operator learned about it only from the refused **State** write at the end. The write is what keeps the takeover safe either way: it is conditional on the **State** that was read, so a holder that kept running past its expired lease fails rather than overwriting whatever the run that took the **Environment** over recorded.

- Surface a contended state-lock wait through the **Progress port**, so a deploy queued behind another run is visible rather than looking like a hang. `StateLockPort.acquire` takes an optional second argument: `operation` names what the hold is for, which a **Backend** whose lock record carries it writes down, and `onWaiting` is called each time the **Backend** backs off. The deploy shell supplies both, forwarding every wait as a new `stateLockWaiting` progress event carrying the environment, how long the wait has run, how long is left, and who holds the environment when the **Backend** could read that. The clack renderer prints the wait; a `ProgressPort` that switches exhaustively over `kind` needs a case for the new event. A `StateLockPort` implementing `acquire(environment)` alone keeps working untouched.

- Recover the deployment record when a **State** write fails after a successful **Apply**. The deploy now names the resources it applied but could not record, writes the unsaved **State** to `.bedrock/recovery/<environment>.json`, and points at `bedrock state push --env <environment>`, the new command that writes a dumped file to the **Backend** configured for that environment. Pushing reports how many resources it wrote and from where, refuses a file that does not parse, is missing, or records a different environment, and removes the file it pushed so it cannot later be replayed over a newer record. A deploy whose **State** write succeeded writes nothing locally.

  The `stateWriteFailed` arm of `DeployError` gains `unrecorded`, the resources that pass applied upstream and the refused write never recorded. Resources an earlier write already persisted are absent from it, as are noops, so a programmatic caller can report what is untracked without diffing the snapshot itself.

- Updated dependencies:
  - @bedrock-rbx/ocale@0.2.0

## 0.1.5

### Patch Changes

- Updated dependencies:
  - @bedrock-rbx/ocale@0.1.5

## 0.1.4

### Patch Changes

- [#538](https://github.com/christopher-buss/bedrock/pull/538) [`28d8379`](https://github.com/christopher-buss/bedrock/commit/28d8379f418cd1865a43825a8ba7b6a38b563fe4) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Stop reporting an HTTP 401 as a missing scope. Roblox answers 401 for a key that
  is invalid, disabled, or expired as well as for one whose scopes fall short, so
  the deploy failure now reads "the API key was rejected" and lists the scope as
  one thing to check. A 403 keeps the definite "missing required scope" wording.

- [#537](https://github.com/christopher-buss/bedrock/pull/537) [`c46477c`](https://github.com/christopher-buss/bedrock/commit/c46477cc643df249aa9a94d3db7bd29cd9fc13ae) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Reject an incomplete developer product instead of deploying it

  A product declared only under `environments.<name>.products` had no root entry to
  fall through to, so a missing `name` or `description` was never caught and the
  product reached Roblox with placeholder-free empty fields. `selectEnvironment`
  and `selectMergedEnvironment` now return the new `incompleteProductEntry` error
  for that case, matching the existing behaviour for game passes and places.

  `IncompleteProductEntryError` joins the `SelectEnvironmentError`, `DeployError`,
  and `PreviewDiffError` unions, and the CLI renders it as
  `product '<key>' is missing '<field>' under environment '<env>'`.

- Updated dependencies [[`5ad2a35`](https://github.com/christopher-buss/bedrock/commit/5ad2a357d6c43ce57c37ca7263124b5c6aa10e12)]:
  - @bedrock-rbx/ocale@0.1.4

## 0.1.3

### Patch Changes

- Updated dependencies [[`10282c6`](https://github.com/christopher-buss/bedrock/commit/10282c6400796788f50edbc88e8ae868d8b5671e)]:
  - @bedrock-rbx/ocale@0.1.3

## 0.1.2

### Patch Changes

- Updated dependencies [[`8338686`](https://github.com/christopher-buss/bedrock/commit/833868626954ec6613d2268cbe8b7a8ccc52310b)]:
  - @bedrock-rbx/ocale@0.1.2

## 0.1.1

### Patch Changes

- [#525](https://github.com/christopher-buss/bedrock/pull/525) [`e896fed`](https://github.com/christopher-buss/bedrock/commit/e896fed5540d8f70e3077146db3b93840d9e605f) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Enrich API errors with request context and summarize gateway error pages.
  `ApiError` now carries the request `method`, `url`, `elapsedMs`, and an
  allowlisted set of `responseHeaders` (server/edge/request-id headers useful for
  escalation), and an HTML load-balancer error page is captured as a short
  `gatewaySummary` rather than retained whole. Deploy failure messages render this
  context on one line — `on METHOD url after Ns`, a gateway summary in place of a
  raw HTML dump, and any captured headers — and no longer re-dump a response body
  whose message already appears in the status line.

- [#524](https://github.com/christopher-buss/bedrock/pull/524) [`8a28977`](https://github.com/christopher-buss/bedrock/commit/8a28977a6f4bd795f0ca8cfe599f7b12ef882590) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Preserve more diagnostic detail on failures. `RateLimitError` now carries the
  429 response body on `details` (parsed JSON or truncated raw text) plus the
  `statusCode`, mirroring `ApiError`. Deploy, codegen, and config-load failure
  messages now render the underlying `cause` chain instead of only the outermost
  error message, so a wrapped build, emit, write, file-read, or config-function
  throw stays diagnosable from the log alone.
- Updated dependencies [[`e896fed`](https://github.com/christopher-buss/bedrock/commit/e896fed5540d8f70e3077146db3b93840d9e605f), [`8a28977`](https://github.com/christopher-buss/bedrock/commit/8a28977a6f4bd795f0ca8cfe599f7b12ef882590)]:
  - @bedrock-rbx/ocale@0.1.1

## 0.1.0

### Minor Changes

- [#512](https://github.com/christopher-buss/bedrock/pull/512) [`9ff30ba`](https://github.com/christopher-buss/bedrock/commit/9ff30baf6537b5a7f2706e6a8f192f5cccbf9dd4) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Add a `bedrock build` CLI subcommand that produces place artifacts by discovering and spawning a `.bedrock/build.ts` override, using the same discovery and spawn contract as `.bedrock/deploy.ts` (credentials forwarded as env-var overrides, `--config`/`--env` in argv) and propagating the override's exit code. The build is entirely the override's job with no built-in default, so a project whose config enables `codegen` but ships no `.bedrock/build.ts` fails with an actionable message, while a project without codegen has nothing to produce and exits successfully. The command is independent of `deploy`: it loads config only when no override is present and can be run standalone.

- [#484](https://github.com/christopher-buss/bedrock/pull/484) [`362f884`](https://github.com/christopher-buss/bedrock/commit/362f8849db45d1615b8c91bc873b3313623c805e) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Add an opt-in codegen engine. When `codegen.enabled` is set in config, bedrock assembles the current state of every declared environment after a successful state write and writes the emitter's returned files through an injected writer (node-fs by default). A partial apply still emits the keys that resolved while the deploy returns `applyFailed`. Surfaces the `Emitter`/`EmitInput`/`CodegenFile` contract, the `CodegenWriterPort` with `createFsCodegenWriter`, and the `CodegenConfig`, `CodegenError`, and `CodegenWriteError` types from the public API. The emitter and output directory used when none are configured are covered by the default-emitter change in this release.

- [#493](https://github.com/christopher-buss/bedrock/pull/493) [`3e86df5`](https://github.com/christopher-buss/bedrock/commit/3e86df5191de8a1fc0ae0925a0374ae0a3725e5e) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Add a zero-config default codegen emitter. When `codegen.enabled` is set and no `emit` override is supplied to `deploy()`, bedrock now writes `resources.luau` — a Luau module of deployed Roblox IDs keyed by environment, then resource key, then that resource's outputs (asset IDs, icon asset IDs, and the like, including the real IDs of redacted resources). Asset IDs are emitted as Luau number literals. Setting `codegen.typeDeclarations: true` also writes a `resources.d.ts` companion so roblox-ts consumers get type-safety over the same module. The output directory defaults to `.bedrock/generated` (consumed as `@bedrock/generated/resources`) when `codegen.output` is unset. The default emitter is exported as `createDefaultEmitter` so a custom `emit` can wrap rather than replace it.

- [#503](https://github.com/christopher-buss/bedrock/pull/503) [`2b2c19f`](https://github.com/christopher-buss/bedrock/commit/2b2c19fe2c2f6e445782b4be33dc237eeb6fc1db) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Add two helpers for writing custom codegen emitters. `findResource(resources, { kind, key })` looks up a single resource in `state.resources`, narrowed to its kind so `outputs` and kind-specific fields are typed without a hand-written predicate; omit `key` to take the first resource of the kind. `codegenViewOf(state, resource)` projects a resource into its redaction-aware codegen view, resolving the resource's `realDisplay` sibling from state for you, so an emitter no longer re-derives the internal `kind:key` composite to call `codegenView`.

- [#502](https://github.com/christopher-buss/bedrock/pull/502) [`9972d63`](https://github.com/christopher-buss/bedrock/commit/9972d638f16fd85008fe8b75887e00b3a4b41539) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Trigger a two-phase rebuild from the codegen-content fingerprint instead of a provisioned `create`. A deploy now rebuilds and republishes a place whenever the generated source _would_ change (including a price/name `update` that embeds a mutable value into the place), not only when a `create` mints a new ID. After codegen runs, `deploy()` hashes the emitted output and rebuilds iff that hash differs from the one stored in state (or a pending-rebuild marker is set), otherwise it publishes the pre-built file; the stored hash advances only on a successful republish, so an aborted rebuild self-heals on the next deploy. The fingerprint is persisted as a diff-ignored `codegenHash` in the adapter-private `$bedrock` envelope and is v1-compatible. Two-phase now requires active codegen: with a rebuild hook but no codegen there is no generated source to fingerprint, so the place publishes in a single pass. Because the rebuild re-runs the build after codegen rewrites source, a two-phase deploy environment needs the build toolchain, not just a pre-built artifact.

- [#498](https://github.com/christopher-buss/bedrock/pull/498) [`9793fcd`](https://github.com/christopher-buss/bedrock/commit/9793fcd96fb4ccb0830a09265bbf1604d696c07d) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Expose real (pre-redaction) display values to codegen emitters. A redacted resource (ADR-024) previously persisted only the pushed placeholder values, so an `emit` function could not recover the real name, price, or description to write into generated game source. Bedrock now persists the real values in a diff-ignored `$realDisplay` sibling on each resource in the state file — `serializeStateFile`/`parseStateFile` own that mapping, while `diff` and the state merge stay redaction-blind. Emitters read a co-located per-field view: `codegenView(resource, realDisplay)` widens each redactable field to `Field<T> = T | { value, redacted }`, and the exported `realValue` / `pushedValue` / `isRedacted` helpers narrow it without hand-rolling the union. Non-redacted fields stay plain scalars. Surfaces `codegenView`, `realValue`, `pushedValue`, `isRedacted`, and the `Field`, `CodegenView`, and `ResourceRealDisplay` types from the public API.

- [#515](https://github.com/christopher-buss/bedrock/pull/515) [`7c8ce8c`](https://github.com/christopher-buss/bedrock/commit/7c8ce8c6b6fc7df5f8ebee3f44b2e021937d498b) Thanks [@christopher-buss](https://github.com/christopher-buss)! - **Breaking:** `deploy` is now the fused composition of `provision → build → publish`, and the in-process rebuild hook is removed.

  - `DeployOptions.rebuild` and `DeployOptions.clearPendingRebuild` are **removed** (deleted, not deprecated), along with the `RebuildHook` and `RebuiltPlace` types and the `rebuildHookThrew` / `pendingRebuildWithoutHook` error variants. `.bedrock/build.ts` is the single build mechanism.
  - For a codegen project, `deploy` always builds after codegen: it runs the provision stage (mint assets, checkpoint with every declared place marked `pendingRebuild`, run the emitter), invokes the new build step once, and publishes the on-disk artifacts. The `codegenHash`-gated "rebuild vs. reuse-pre-built" branch is retired; `codegenHash` is bookkeeping only. No-codegen projects still publish pre-built place files in a single pass.
  - New `DeployOptions.build` (`BuildStep`) supplies the build programmatically; the CLI injects one that spawns the discovered `.bedrock/build.ts` override on the same credential/argv contract as `bedrock build`. Codegen enabled with places declared but no build step available is a `missingBuildStep` error; a throwing build step surfaces `buildFailed` with the checkpoint marker persisted, self-healing on the next green run.
  - No-op deploys upload nothing via the place file-hash comparison, and a green deploy settles the `pendingRebuild` marker (republished and already-current places clear it; only failed places keep it).
  - `bedrock diff` now reports persistent `pendingRebuild` markers as drift ("N place(s) minted but unpublished"), and `DiffPreview` gains a required `pendingRebuild` key list.

- [#514](https://github.com/christopher-buss/bedrock/pull/514) [`a3ad783`](https://github.com/christopher-buss/bedrock/commit/a3ad7834e95da822f48df81d177a895382a5ad2e) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Add `provision` and `publish` commands that split the two-phase deploy at its checkpoint seam. `provision` runs the asset stage plus codegen (minting IDs, persisting mutable asset fields, running the emitter, and setting the `pendingRebuild` marker) without building or publishing any place. `publish` is a pure uploader that publishes the on-disk artifact for each `pendingRebuild` place (deduped by file hash), clearing the marker per republished place, with no mint, codegen, or build. Both are exposed programmatically (`provision(options)`, `publish(options)`) and as CLI subcommands (`bedrock provision`, `bedrock publish`), each overridable via `.bedrock/provision.ts` / `.bedrock/publish.ts`. `deploy` behaviour is unchanged.

  `provision` reads only asset inputs and `publish` reads only place inputs, so `provision` can run before the place artifact is built and neither stage fails on a file-backed input it does not own (a place `.rbxl` for `provision`, an asset icon for `publish`).

  `buildDesired` now takes a single options object (`buildDesired({ resources, readFile, includeKind? })`) instead of positional `(resources, readFile)` arguments, gaining an optional `includeKind` predicate that limits which kinds are read and normalized.

- [#517](https://github.com/christopher-buss/bedrock/pull/517) [`29bcf4e`](https://github.com/christopher-buss/bedrock/commit/29bcf4ef7915d6561a8c9736f3f08e79c7351c24) Thanks [@christopher-buss](https://github.com/christopher-buss)! - CLI overrides now run on the runtime that invoked the CLI instead of requiring Bun.

  `bedrock <command>` dispatches a `.bedrock/<command>.ts` override by spawning
  `process.execPath` (the same binary already executing the CLI) rather than a
  hardcoded `bun` looked up on `PATH`. Running the CLI through node no longer
  requires a Bun install, and running it through Bun keeps Bun.

  **Breaking** for projects whose overrides relied on the implicit Bun runtime:
  under node the override must use erasable-syntax TypeScript (no enums or
  namespaces) and relative imports must spell out their `.ts` extension. The
  package's supported node range (>= 24.12) executes TypeScript natively. Invoke
  the CLI through Bun (`bunx bedrock ...`) to keep the previous behavior.

- [#487](https://github.com/christopher-buss/bedrock/pull/487) [`8589d93`](https://github.com/christopher-buss/bedrock/commit/8589d937082145332f74af0661d5e271d9e769b3) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Add the happy-path two-phase deploy. Supply a `rebuild` hook to `deploy()` and, when the diff contains a provisioned `create` (a game pass or developer product), bedrock mints the assets first, persists them with a pending-rebuild marker, runs codegen, invokes the hook with the post-asset-stage state, then republishes each returned place from the hook's rebuilt bytes, embedding freshly minted IDs in a single deploy instead of a second one. Multi-place universes republish per keyed entry, and the marker is cleared once the places are republished. With no hook supplied, places publish in a single pass exactly as before. Surfaces the `RebuildHook`, `RebuiltPlace`, and `ResourceApplyContext` types from the public API; `ResourceDriver.create`/`update` now accept an optional apply-context argument.

- [#489](https://github.com/christopher-buss/bedrock/pull/489) [`d5a7c37`](https://github.com/christopher-buss/bedrock/commit/d5a7c378d5198112c2965b5c42a3c5dd1f06404c) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Make two-phase deploy self-healing and convergent. A rebuild hook that throws now leaves the minted asset outputs and the pending-rebuild marker persisted and returns a `rebuildHookThrew` error instead of crashing `deploy()`. The next deploy re-activates two-phase from that marker (the assets are already created, so they `noop`) and republishes the marked place, forcing the publish even when the place's own diff is a `noop`. A marker present with no rebuild hook available is now a hard error (`pendingRebuildWithoutHook`) rather than a green-but-stale success; pass the new `clearPendingRebuild` option to `deploy()` to clear a stuck marker and deploy normally when deliberately abandoning two-phase. On a partial asset failure the deploy now also emits codegen for the resolved keys only.

### Patch Changes

- [#491](https://github.com/christopher-buss/bedrock/pull/491) [`b68a2df`](https://github.com/christopher-buss/bedrock/commit/b68a2df1437f75878cdcccf66dd8193e57bf5a67) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Cut the gist state adapter's GitHub API usage on writes. After a state write, the read-your-write visibility poll now issues conditional GETs (`If-None-Match`) once a stale replica reveals its ETag: a replica still serving the prior body answers `304 Not Modified`, which GitHub does not count against the primary REST rate limit. A slow-to-propagate write now costs roughly one charged GET instead of one per poll attempt, lowering the chance of a `403` rate-limit exhaustion under frequent deploys.

- [#523](https://github.com/christopher-buss/bedrock/pull/523) [`cab8151`](https://github.com/christopher-buss/bedrock/commit/cab81510cd38b108e74f844e802d209fd1c4766b) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Gist state read/write failures now carry GitHub's error response body
  (bounded to 500 characters) in the failure reason instead of only the status
  code, and state-path network errors name the transport code (for example
  `ECONNRESET`) from the fetch error's cause chain.

- [#482](https://github.com/christopher-buss/bedrock/pull/482) [`b36a6eb`](https://github.com/christopher-buss/bedrock/commit/b36a6ebf5ea51f278afe147895041b98001342ad) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Initial 0.1.0 stable release. Graduates the package from the `0.1.0-beta` line to a stable, semver-tracked release with a published changelog and provenance.

- [#492](https://github.com/christopher-buss/bedrock/pull/492) [`05a1b49`](https://github.com/christopher-buss/bedrock/commit/05a1b49f1f3eee5a196bec185ebe6ac76294daa0) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Correct package documentation and publish metadata for the first release: fix the README quick-start examples to match the real config and client APIs, ship a LICENSE file inside each package, and repair the ocale package repository link.

- [#495](https://github.com/christopher-buss/bedrock/pull/495) [`fe924a2`](https://github.com/christopher-buss/bedrock/commit/fe924a29a396cd67c9b3dfa3c33bf52841696540) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Document the introducing version of every public symbol with a JSDoc `@since 0.1.0` tag, now surfaced in the API docs and IDE hovers.

- [#523](https://github.com/christopher-buss/bedrock/pull/523) [`cab8151`](https://github.com/christopher-buss/bedrock/commit/cab81510cd38b108e74f844e802d209fd1c4766b) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Surface the API response body on deploy failure lines. A driver failure whose
  error carried a response body (for example a bare `HTTP 400` from a place
  publish) now appends that body (bounded to 500 characters) to both the live
  per-resource progress line and the terminal failure summary, so the cause is
  diagnosable from CI logs alone. The live progress line also now routes
  permission failures through the same grant-scope guidance as the terminal
  summary, and unexpected throws print their `cause` chain instead of a static
  `unexpected error` marker.

- [#488](https://github.com/christopher-buss/bedrock/pull/488) [`508119c`](https://github.com/christopher-buss/bedrock/commit/508119c5b14a58599a6c9175e3ae87008f5398bb) Thanks [@christopher-buss](https://github.com/christopher-buss)! - Abort the two-phase rebuild when the asset stage fails. A deploy whose asset stage could not apply or persist now surfaces that failure (`applyFailed` / `stateWriteFailed`) instead of invoking the rebuild hook and republishing over half-applied state, so an asset-stage error is no longer masked behind a later republish result.

- Updated dependencies [[`1a12607`](https://github.com/christopher-buss/bedrock/commit/1a12607219e843249bf3f9e326586a57528577ca), [`cab8151`](https://github.com/christopher-buss/bedrock/commit/cab81510cd38b108e74f844e802d209fd1c4766b), [`b36a6eb`](https://github.com/christopher-buss/bedrock/commit/b36a6ebf5ea51f278afe147895041b98001342ad), [`05a1b49`](https://github.com/christopher-buss/bedrock/commit/05a1b49f1f3eee5a196bec185ebe6ac76294daa0), [`fe924a2`](https://github.com/christopher-buss/bedrock/commit/fe924a29a396cd67c9b3dfa3c33bf52841696540)]:
  - @bedrock-rbx/ocale@0.1.0
