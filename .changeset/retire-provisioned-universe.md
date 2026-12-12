---
"@bedrock-rbx/core": patch
---

Retire a provisioned universe removed from config under `orphans: "retire"`: set it private, remove its experience icon and rename its root place `[Retired] <Key>`, then drop the universe and its root place from State. Open Cloud cannot delete a universe, so the retire report says the universe stays live on Roblox. Removing an adopted universe is still refused. `RetireOperation.current` can now hold a universe.
