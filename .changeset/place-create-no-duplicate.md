---
"@bedrock-rbx/core": patch
---

Never create a second place for a tracked Key. Deploy writes State right after each place create, so a later failure or an interrupt keeps the new `placeId`. A place create that ends without a known result (a server error, a timeout or an abort) is not retried: the run stops, tells you to import the place, and records the Key in `unconfirmedPaidCreates` (new optional `kind: "place"`), so later deploys refuse until you import it, give the entry a new Key, or remove the entry; the next deploy then clears the marker. Removing `placeId` from a deployed place keeps the same place, its ID moved into `outputs.placeId`; adding the tracked ID back is a no-op, and a different ID fails with a pointer to Import or a Key rename. Import now accepts a place left unlinked in another Environment, as a deploy there provisions it. Deploy now awaits `onCreated` and writes State for each create.
