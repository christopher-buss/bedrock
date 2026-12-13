---
"@bedrock-rbx/core": patch
---

Provision places that name no `placeId`: deploy creates the place from `templatePlaceId` (Roblox's Baseplate by default), applies its metadata and icon in the same run, and records the new ID in State as `outputs.placeId`. `IncompletePlaceEntryError` is deprecated and no longer returned.
