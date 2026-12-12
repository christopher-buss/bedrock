---
"@bedrock-rbx/core": patch
---

Check the API key before the universe create: deploy sends the universe create route a request with no template, which Roblox rejects without creating anything. A key without `universe:write` fails the run before the create, and the message says the grant must cover all experiences; an unexpected reply warns and the run goes on. Universe Drivers gain `probeCreate`, and `CreateKeyRejectedError` and `CreateKeyCheckInconclusiveEvent` take `resourceKind: "universe"`. A universe create that ends without a known result (a server error, a timeout or an abort) is not retried: the run stops, tells you to import the universe by naming its `universeId`, and records it in `unconfirmedPaidCreates` (new `kind: "universe"`), so later deploys refuse until the config names the ID. An interrupt or a later failure after the create keeps the new `universeId` and `rootPlaceId` in State.
