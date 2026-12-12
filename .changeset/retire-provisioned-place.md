---
"@bedrock-rbx/core": patch
---

Retire a provisioned place: rename it `[Retired] <Key>`, clear its description, set `serverSize` to 1 and remove its icon, then drop it from State. Open Cloud cannot delete a place, so the retire report says the place stays live on Roblox. The retire event carries `staysLive: true` for such a place.
