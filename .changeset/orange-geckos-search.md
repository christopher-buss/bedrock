---
"@bedrock-rbx/actions": patch
---

The deploy action's `gist-token` input is now optional. Only gist-backed state reads it, so omit it when you use another state backend, such as `@bedrock-rbx/state-s3`.
