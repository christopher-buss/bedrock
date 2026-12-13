---
"@bedrock-rbx/core": patch
---

An Interrupt now stops a Deploy within the 5 s grace from the moment it takes the lock, not only during Apply. Reads and checks sent before Apply (the live check, icon reads, the universe owner check, the start place read, the key check, and the badge quota reads) get the request signal. No new read starts after the signal aborts, and a read in flight is aborted when the grace ends. The run then releases the lock and returns `interrupted` without writing State it did not change. Each Driver read and check takes an optional `ResourceReadContext` with that signal, and the built-in Drivers pass it to Open Cloud.
