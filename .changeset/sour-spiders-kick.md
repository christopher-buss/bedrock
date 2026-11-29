---
"@bedrock-rbx/core": patch
---

`icon: none` now removes an icon that was set outside bedrock, also when bedrock never recorded an icon for the place or universe. The live check reports the live icon as an out-of-band `icon` edit, and the next deploy finds no icon and plans nothing.
