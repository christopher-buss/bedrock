---
"@bedrock-rbx/core": patch
---

Check the API key before the first place create: deploy sends the place create route a request with no template, which Roblox rejects without creating anything. A key without the `universe.place:write` scope fails the run before any Operation; an unexpected reply warns and the run goes on. A run that creates no place sends no check. Place Drivers gain an optional `probeCreate`.
