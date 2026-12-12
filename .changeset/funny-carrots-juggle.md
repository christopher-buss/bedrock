---
"@bedrock-rbx/core": patch
---

Deploy provisions a `universe` entry that names no `universeId`. It creates the universe from the `startPlace` entry's `templatePlaceId` (Baseplate by default), owned by `groupId` when declared, gives the root place to the `startPlace` entry, and records the new `universeId` and `rootPlaceId` in Outputs before any other Operation. Validation rejects a provisioned universe without `startPlace`, or whose `startPlace` names no place entry in that Environment. `UniverseOutputs` gains an optional `universeId`, `DeployError` gains `universeProvisionFailed`, and a universe Driver gains an optional `createUniverse`.
