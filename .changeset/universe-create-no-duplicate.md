---
"@bedrock-rbx/core": patch
---

Check the API key before the universe create: deploy sends the universe create route a request with no template, which Roblox rejects without creating anything. A key without `universe:write` fails the run before the create, and the message says the grant must cover all experiences; an unexpected reply warns and the run goes on. Universe Drivers gain `probeCreate`, and `CreateKeyRejectedError` and `CreateKeyCheckInconclusiveEvent` take `resourceKind: "universe"`.
