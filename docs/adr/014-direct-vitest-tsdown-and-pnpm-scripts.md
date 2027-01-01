# ADR-014: Direct Vitest, tsdown and pnpm Scripts

**Date:** 2027-01-01 **Status:** Accepted

Decision Makers: Maintainer  
Tags: developer-workflow, tooling, build, test, task-runner

## Context

Bedrock builds its libraries with tsdown, tests with Vitest, and runs tasks
across the workspace. Until this decision, all three ran behind
[Vite+](https://vite.plus) (`vp pack`, `vp test`, `vp run`), configured from a
`vite.config.ts` in each package and a shared `@bedrock-rbx/vite-config`
package. Vite+ also replaced `vite` workspace-wide with its own fork through a
pnpm override.

The reference repository,
[`christopher-buss/jest-roblox-cli`](https://github.com/christopher-buss/jest-roblox-cli),
calls each tool directly and shares its test settings from a root
`vitest.shared.ts`. Its shared configs assume the tools themselves, not a
wrapper.

## Decision

Call each tool directly:

- **Builds** run `tsdown`, from a `tsdown.config.ts` in each published package.
  The shared build settings (`publint`, the unused-dependency check, the exports
  sort) live in `@bedrock-rbx/testing/tsdown`.
- **Tests** run `vitest`, from a `vitest.config.ts` in each package. Each one
  extends the root `vitest.shared.ts`. The root `vitest.config.ts` discovers the
  packages with `projects: ["packages/*", "apps/*"]`.
- **Tasks** run through `pnpm -r run <task>`.
- The shared test config sets `isolate: false` and `pool: "threads"`: test files
  in a worker share one module cache and one process. A spec that leaves module
  state behind, or that relies on a per-file process, is fixed in the spec, not
  by turning isolation back on.

`vite` resolves to the upstream package; the pnpm override is removed.

## Consequences

- One tool per job, each with its own documentation and issue tracker, and no
  fork layer between Bedrock and upstream Vite.
- The `vp run` task cache is gone. Only `build` used it; the test run takes most
  of the hook time.
- A spec cannot assume a fresh module graph or a unique `process.pid`. A spec
  that mocks a module that other files also import loads its subject after
  `vi.resetModules()`, and a spec that scans the temp directory points the temp
  directory at a folder of its own.
- Packages import the shared config as `@bedrock-rbx/bedrock/vitest.shared.ts`.
  The root links itself into `node_modules` (`link:.`), so a Stryker sandbox
  inside a package resolves the file the same way; a `../../` path does not
  reach the root from there.

## Alternatives Considered

### Keep Vite+

Rejected. The shared configs of the reference repository target the tools
directly, and the fork override made every Vite and Vitest upgrade wait for a
Vite+ release.
