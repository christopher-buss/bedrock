---
"@bedrock-rbx/ocale": patch
---

Fix `AssetsClient.updateIcon` failing with HTTP 400 under Node: the JSON `request` part is now sent as a form field, not a file.
