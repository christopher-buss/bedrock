---
"@bedrock-rbx/ocale": patch
---

Luau Execution task submit and get no longer fail when the server returns a fractional timeout such as `5.500s`; `timeoutSeconds` now surfaces it as `5.5`. The validated fake HTTP client also accepts a task submit that sets `timeoutSeconds`.
