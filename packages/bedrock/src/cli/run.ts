#!/usr/bin/env node
import process from "node:process";

import { createProg } from "./index.ts";

// The guard keeps the wiring out of coverage and mutation runs.
if (import.meta.main) {
	createProg().parse(process.argv);
}
