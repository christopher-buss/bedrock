---
"@bedrock-rbx/ocale": patch
---

Retry a short guided 429 as soon as its `retry-after` passes, without the documented window spacing on top. Later requests on the same operation are still spaced from that retry.
