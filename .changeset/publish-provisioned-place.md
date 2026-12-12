---
"@bedrock-rbx/core": patch
---

Publish a provisioned place's file in the same deploy that creates it, over the template content. When the publish fails, State keeps the `placeId` and the next deploy publishes without a second create. Drivers get an optional `onCreated` hook on `ResourceApplyContext` for this.
