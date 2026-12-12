---
"@bedrock-rbx/core": patch
---

Deploy provisions a `universe` entry that names no `universeId`. It creates the universe from the `startPlace` entry's `templatePlaceId` (Baseplate by default), owned by `groupId` when declared, gives the root place to the `startPlace` entry, and records the new `universeId` and `rootPlaceId` in Outputs before any other Operation. A provisioned universe needs a `startPlace` that names a place entry in that Environment: validation rejects a `startPlace` that names none, and selecting an Environment that provisions its universe without `startPlace` fails with `incompleteUniverseEntry` naming `startPlace`, so other Environments of the config still deploy. `UniverseOutputs` gains an optional `universeId`, `DeployError` gains `universeProvisionFailed`, a universe Driver gains an optional `createUniverse`, and `IncompleteUniverseEntryError.missingField` gains `"startPlace"`.
