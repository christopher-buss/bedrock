---
"@bedrock-rbx/core": patch
---

A `universe` entry that names no `universeId` is accepted when its new `startPlace` names the place entry that takes the root place; validation rejects a provisioned universe without `startPlace`, or whose `startPlace` names no place entry in that Environment. `UniverseOutputs` gains an optional `universeId`.
