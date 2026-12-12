# ADR-038: Provisioning universes and places

Date: 2026-12-12 Status: Accepted

## A universe or place entry without an ID is created, and its ID becomes an Output

Until now the `universe` and `place` kinds were adopted only: the user supplied
an existing `universeId` or `placeId`, because Open Cloud had no route to create
either. A new Environment needed a manual trip to Creator Hub, and the Mantle
migration path lost Mantle's create-on-first-deploy. On 2026-12-10 Open Cloud
documented both routes, marked `EXPERIMENTAL`:

- `POST /universes/v1/universes/create` (scope `universe:write`, optional
  `?groupId=`) returns `{ universeId, rootPlaceId }`.
- `POST /universes/v1/user/universes/{universeId}/places` (scope
  `universe.place:write`) returns `{ placeId }`.

We support both patterns on both kinds. An entry that names its ID is adopted,
as today. An entry without one is provisioned: bedrock creates the item and
records the ID as an Output in State, like a game pass. `universeId` and
`placeId` become optional in config. Codegen can surface the new IDs; bedrock
does not write them back to config.

We ship while the routes are `EXPERIMENTAL` and say so in the docs. Place
provisioning in an existing universe lands first; universe provisioning second.

### Facts from a live probe (2026-12-11, user-owned API key)

- Both routes reject a request without `templatePlaceId` (`400`), although the
  spec does not mark it required. Roblox cannot create an empty place.
- The place route copies the template's latest version, from a template the key
  owner owns or from the public Baseplate (`95206881`). The universe route
  accepted Baseplate and rejected an existing universe's root place.
- A new universe is private and owned by the API key owner when `groupId` is
  absent. New items are named `<user>'s Place: MMDDYYYY_<n>`.
- Universe create needs `universe:write` granted on all experiences. A key with
  the scope gets `400`/`500` for an invalid template; a key without it gets
  `403`. No item is created in either case.

## Decision details

**Create.** Every provisioning names a template place: the entry's optional
`templatePlaceId`, else Baseplate `95206881`. When the entry has `filePath`,
bedrock publishes it over the template content in the same run. A file is never
the template: no route accepts one.

**Universe owner.** An optional `groupId` on the universe entry (root,
overridable per Environment) is passed to the create and to nothing else.
Absent, the API key owner owns the universe. After the create, bedrock keeps
reading the owner from the live universe, as it does for icon uploads and
payment. A declared `groupId` that differs from the live owner fails the run:
there is no route to transfer a universe. The Mantle migrator carries
`experience.groupId` into this field instead of warning.

**Root place.** The universe create also makes a root place. A provisioned
universe entry names the place entry that takes it with `startPlace: "<Key>"`.
The field is required for a provisioned universe and read only by the create:
Open Cloud cannot change a root place.

**Provision stage.** Universe provisioning runs in its own stage before Diff.
The stage creates the universe and its root place, writes State, then builds the
drivers with the new `universeId`, and the deploy continues as today. Place
creates run in the existing provision stage, before the Build step, so Codegen
sees a new `placeId` (ADR-026's trigger "any provisioned create" covers them).

**No duplicate items.**

- State is written right after each create.
- A send whose outcome is unknown stops the run and tells the user to Import the
  item, as for an Unconfirmed paid create.
- Bedrock never creates for a Key that State already tracks. Removing the ID
  from a deployed adopted entry moves the tracked ID to Outputs.
- Adding an ID to a provisioned entry is a no-op when it equals the Output and
  an error otherwise, pointing at Import or Key rename.

**Key probe.** Before the first create in a run, bedrock sends each route the
plan needs an invalid template (`{}` for the place route, whose bogus-ID reply
is a bare `500`). `400` passes; `403` fails the run naming the missing scope and
that it must cover all experiences; any other reply warns and continues.

**Retire.** Neither item can be deleted or archived through Open Cloud. Retire
hides what it can, then untracks:

- Place: name `[Retired] <Key>`, clear the description, `serverSize` 1, remove
  the icon. Per-place Direct Access Control is cookie-only, so bedrock cannot
  close direct joins.
- Universe: set private, deactivate, remove the experience icon, rename the root
  place.

## Considered Options

Kind model:

- **Adopted or provisioned per entry.** Chosen. Existing configs and the Mantle
  path keep working unchanged.
- **Provisioned only.** Every adopted config would need an Import to migrate.

Universe owner:

- **`groupId` on the universe entry, create-only.** Chosen.
- **No field; the key owner always owns it.** A user key could never create in a
  group, which Roblox permits with `?groupId=`.
- **A project-level `owner` setting** read by universe create, icon uploads and
  badge payment. Adds a second source of truth next to the live universe owner
  that bedrock already reads, and overlaps `paymentSource`.
- **A required `owner: "user" | { groupId }`.** Explicit, but one more required
  line on every provisioned config for the common user-owned case.

Where the new `universeId` reaches dependent drivers:

- **A stage before Diff.** Chosen. ADR-023's parallel Apply rests on no
  Operation consuming another's Outputs within one Apply; the stage keeps that
  true.
- **Pass `universeId` between Operations during Apply.** Breaks ADR-023's
  premise and orders every Operation after the universe create.

## Consequences

- The universe create needs a key whose `universe:write` covers all experiences,
  a broader grant than any other bedrock operation.
- Still to prove in e2e: whether a key without the scope gets `403` for the `{}`
  probe, what owner a group-owned key gets with no `groupId`, and why the
  universe route rejects a root place as template.
- If Roblox changes or removes the `EXPERIMENTAL` routes, provisioned entries
  fail at create. Adopted entries are unaffected.

## Amendment: 2026-12-12, e2e probe results

Probes in `apps/e2e/tests/probes/provision-create-routes.spec.ts`, run with a
user-owned key that has both scopes:

- The universe route rejects a place the key owner owns as template, root place
  or not, with `400` "Invalid template place.". The root place was not the
  cause. Roblox's Baseplate is accepted. The place route accepts the same owned
  places. A provisioned universe's `startPlace` therefore keeps the Baseplate
  template and publishes its own content with `filePath`; the user docs say so.
- `{}` still gets `400` on both routes and creates nothing.
- A user-owned key with access to the test universe but without
  `universe.place:write` and `universe:write` gets `403` for `{}` on both
  routes. This is the reply the key check relies on.

Not probed: the owner of a universe that a group-owned key creates with no
`groupId`. Roblox deprecates group-owned keys, and bedrock does not support
them. Use a user-owned key, for example on a service account, and declare the
owner with `groupId`.

## Amendment: 2026-12-12, Key probe timing

The Decision text "before the first create in a run, bedrock sends each route
the plan needs" describes the probe set, not its timing. Each route is probed
once, right before the first create of its kind. The universe route is probed
and the universe created first (the provision stage runs before Diff), then the
place route is probed before the first place create. A `403` on the place route
therefore stops the run after the universe exists; the universe stays in State
and the next run reuses it.

Also from review: the `startPlace` entry that names no `placeId` binds to the
universe's root place whenever the universe ID is known, adopted or provisioned.
Bedrock never plans a create for it, so naming `universeId` alone recovers from
a universe create with an unknown result.
