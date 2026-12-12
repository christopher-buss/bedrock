---
"@bedrock-rbx/core": patch
---

Retire a provisioned universe removed from config under `orphans: "retire"`: set it private, remove its experience icon and rename its root place `[Retired] <Key>`, then drop the universe and its root place from State. Open Cloud cannot delete a universe, so the retire report says the universe stays live on Roblox. Deploy refuses the retirement while config still declares a place State tracks, and keeps the universe in State while a place retirement fails, so the next run retries it. `bedrock diff` reads the universe State tracks to preview its retirement. Removing an adopted universe is still refused, by the preview too. `RetireOperation.current` can now hold a universe.
