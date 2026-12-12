---
"@bedrock-rbx/ocale": patch
---

Fix `AssetsClient.updateIcon` failing with HTTP 400 under Node by sending the `request` part as a form field.
