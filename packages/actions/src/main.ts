import * as core from "@actions/core";

import process from "node:process";

import { executeCommitBackAction } from "./commit-back-action.ts";
import { createGitExec } from "./git-exec.ts";

// Composition root only — all logic lives in executeCommitBackAction. The
// guard keeps the wiring out of coverage and mutation runs.
if (import.meta.main) {
	void executeCommitBackAction({ environment: process.env, git: createGitExec(), io: core });
}
