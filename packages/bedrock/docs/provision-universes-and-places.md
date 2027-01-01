# Provision Universes and Places

A universe or place entry that names its Roblox ID is **adopted**: bedrock
manages an item that already exists. An entry without an ID is **provisioned**:
bedrock creates the item on the first deploy and records its ID in state.

> [!WARNING]
> **Experimental**
>
> Provisioning uses two Open Cloud routes that Roblox marks `EXPERIMENTAL`.
> Roblox can change or remove them without notice. If that happens, a deploy
> that must create a universe or place fails at the create. Adopted entries do
> not use these routes and are not affected.

## Required API key scopes

Add these scopes to `BEDROCK_API_KEY` in addition to the scopes for the
resources you manage:

| To provision | Scope                  | Grant                                       |
| ------------ | ---------------------- | ------------------------------------------- |
| A place      | `universe.place:write` | The universe that gets the place            |
| A universe   | `universe:write`       | **All experiences**, not chosen experiences |

The universe create needs `universe:write` on all experiences, a broader grant
than any other bedrock operation. A grant on chosen experiences is not
sufficient.

Right before the first create of each kind in a run, bedrock sends that route a
request that Roblox rejects without creating anything. If Roblox refuses the key
(HTTP `403`), the run stops before that create and names the missing scope. Any
other unexpected reply gives a warning, and the run continues.

Bedrock checks and creates the universe first, then checks the place route. If
the place route refuses the key, the new universe stays in state, and the next
run reuses it after you fix the key.

## Provision a place

Omit `placeId` in the Environment's `places` overlay, or omit the overlay:

```ts
import { defineConfig } from "@bedrock-rbx/core/config";

export default defineConfig({
	environments: {
		production: {
			places: { "start-place": { placeId: "1234567890" } },
			universe: { universeId: "9876543210" },
		},
	},
	places: {
		"lobby": { displayName: "Lobby", filePath: "places/lobby.rbxl" },
		"start-place": { displayName: "Start Place", filePath: "places/start.rbxl" },
	},
	state: { backend: "gist", gistId: "abc123def456" },
});
```

Here `start-place` is adopted and `lobby` is provisioned in the production
universe. Each Environment is its own universe, so each Environment that omits
the `placeId` provisions its own place.

Roblox cannot create an empty place. Bedrock copies a template place:

- **`templatePlaceId`** names the template. Set it on the root place entry or on
  a place overlay; the overlay value wins. The API key owner must own the
  template, or it must be public.
- Without `templatePlaceId`, bedrock copies Roblox's public Baseplate
  (`95206881`).

The template is read only by the create. A change to `templatePlaceId` after the
place exists has no effect.

When the entry has a `filePath`, bedrock publishes the file over the template
content in the same deploy. The order is: create, then metadata and icon, then
publish. Codegen runs after the create, so generated code sees the new
`placeId`.

## Provision a universe

Omit `universeId` and name the place entry that takes the universe's root place
with `startPlace`:

```ts
import { defineConfig } from "@bedrock-rbx/core/config";

export default defineConfig({
	environments: { production: {}, staging: {} },
	places: {
		"start-place": { displayName: "Start Place", filePath: "places/start.rbxl" },
	},
	state: { backend: "gist", gistId: "abc123def456" },
	universe: { startPlace: "start-place", voiceChatEnabled: true },
});
```

Each Environment provisions its own universe. Bedrock creates the universe
before it compares config with the live items, writes state at once, then
deploys the rest of the Environment into the new universe.

- **`startPlace`** is required when the universe names no `universeId`. It must
  name a place entry that exists in every Environment that provisions the
  universe, and that entry cannot declare a `placeId` there. Open Cloud cannot
  change a root place, so the `startPlace` entry always takes the universe's
  root place, and bedrock never creates a place for it. This also holds when the
  universe names its `universeId` and the `startPlace` entry names no `placeId`.
- **`groupId`** names the group that owns the new universe. Set it on the root
  `universe` block or per Environment. Without it, the API key owner owns the
  universe. After the create, `groupId` is a check: the run fails when that
  group does not own the live universe, because Open Cloud cannot transfer a
  universe. The same check applies to an adopted universe that sets `groupId`.
- **Template.** The universe create copies the `templatePlaceId` of the
  `startPlace` entry, or Roblox's Baseplate. This route accepts Roblox's
  Baseplate but rejects a place that the API key owner owns, root place or not
  (HTTP `400` "Invalid template place."). To start from your own content, keep
  the Baseplate template and set `filePath` on the `startPlace` entry: bedrock
  publishes the file in the same deploy.

A new universe is private. Roblox names the universe and its root place
`<user>'s Place: <MMDDYYYY>_<n>`; set `displayName` on the universe and the
place to change the names.

## What bedrock does not do

- **Write IDs back to config.** A provisioned ID is an output in state. Read it
  from state or with Codegen.
- **Create twice.** Bedrock writes state right after each create, and never
  creates for a Key that state already tracks. Adding the provisioned ID to the
  entry later is a no-op. A different ID is an error: use Import or a Key
  rename.
- **Retry a create.** A create whose result is unknown (a `5xx` reply, a
  malformed reply, a timeout, or a network failure after the request left) stops
  the run, and every later run, until you resolve it. Check Creator Hub. If the
  item exists, import it: for a universe, set `universeId` to its ID in config.
  That is enough: the `startPlace` entry takes the universe's root place. If it
  does not exist, follow the instructions in the error message.
- **Delete.** Open Cloud cannot delete a universe or a place. See
  [Remove or Rename Resources](./remove-or-rename-resources.md) for what
  retiring a provisioned item does.
