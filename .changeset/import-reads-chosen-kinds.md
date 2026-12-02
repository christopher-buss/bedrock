---
"@bedrock-rbx/core": patch
---

`bedrock import` takes `--kind <kinds>` (comma-separated: `game-pass`, `developer-product`, `badge`, `place`, `universe`) and then reads only those kinds, in the source Environment and in the other Environments it links to, so an API key needs only their scopes. When a live read is refused for a missing scope, `import`, `diff` and `deploy` now name the scope and where to grant it, and `import` points to `--kind`.
