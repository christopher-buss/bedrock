---
"@bedrock-rbx/core": patch
---

Add an optional `groupId` to the universe entry, at the root or per Environment. When it is set, each Deploy reads the live universe owner and fails before any Operation if another group or a user owns the universe. Bedrock never writes `groupId` to Roblox. Universe Drivers gain an optional `readOwner` method for this check.
