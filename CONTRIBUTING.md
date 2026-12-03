# Contributing to Bedrock

Bedrock is a solo-maintainer project built in the open. Contributions are
welcome, but the workflow is inverted from a typical OSS repo. This page
describes the model first, then the mechanics.

## Prompt requests, not pull requests

This project is organized around prompt requests, a framing borrowed from Peter
Steinberger:

> I don't like pull requests (PRs) any more. A large chunk code change doesn't
> tell me much about the intent or why it was done.
>
> I now prefer prompt requests. Just share the prompt you ran / want to run. If
> I think it's good, I'll run it myself and merge it.

The default path for an external contribution:

1. Open a [Discussion](https://github.com/christopher-buss/bedrock/discussions)
   describing the change you want.
2. Share the prompt you would run to make it happen. Not the diff, the prompt.
3. If the idea lands, I run the prompt, review the output, and merge.

Intent is the scarce thing. A prompt captures it directly; a diff hides it
behind output. Adjusting scope before the model runs is cheaper than adjusting
it after.

## When a pull request is fine

Trivial or mechanical changes (typo, docs fix, one-line bug fix) can come in as
a normal PR. Anything larger should start in Discussions so scope is aligned
before code is written. PRs that should have been prompt requests will be closed
with a pointer here.

## Issues are maintainer-only

Please do not open issues directly. External input goes through
[Discussions](https://github.com/christopher-buss/bedrock/discussions):

- **Q&A** for usage questions
- **Ideas** for feature proposals and prompt requests
- **Bug reports** as a Discussion with reproduction steps

I convert matured Discussions into tracked issues when work is ready to start.

For security vulnerabilities, see [SECURITY.md](./SECURITY.md). Never report
those publicly.

## Writing a good prompt request

A good prompt is specific enough to produce the change you want, loose enough
that the model has room to pick a reasonable implementation.

Include:

- **Goal.** One sentence about the outcome.
- **Context.** File paths, relevant conventions, ADRs the change touches.
- **Constraints.** Public API stability, TDD discipline, dependency policy,
  anything that must or must not change.
- **Done looks like.** Which tests pass? What is manually verifiable?

Reference the rules in the
[rules section below](#rules-the-generated-code-still-has-to-meet) directly in
your prompt so the model does not need a second pass.

## ADR-gated changes

Proposals in any of these buckets need an Architecture Decision Record before
any code runs:

- New dependencies, build tools, or cross-cutting patterns
- New architectural layers, boundaries, or abstractions
- External integrations (APIs, auth, storage backends)
- Data-model or configuration-format changes
- Breaking API changes

See [ADR-006](./docs/adr/006-adr-enforcement.md) for the full list and the
collaborative Q&A process. Start the ADR in a Discussion; I will shape it into
the repo format once the decision is clear.

## Rules the generated code still has to meet

The bar is the same whether a human or an agent writes the diff:

- **Test-driven.** Every line of production code is written in response to a
  failing test (RED -> GREEN -> REFACTOR). See
  [ADR-003](./docs/adr/003-testing-strategy.md).
- **100% coverage** across statements, branches, functions, and lines on
  `src/**`. CI enforces this.
- **Commit style.** `type(scope): kebab-case subject`. Scope-enum: `actions`,
  `core`, `deps`, `e2e`, `example-ci-codegen`, `example-minimal`, `global`,
  `ocale`, `state-s3`, `testing`, `tsconfig`, `vite`, `website`. `ci`, `chore`,
  `docs`, `build`, `refactor` are types, not scopes. Print the list commitlint
  is enforcing with `echo "feat(bogus): subject" | pnpm commitlint`.
- **Change intent.** A change to a versioned package (`@bedrock-rbx/core`,
  `@bedrock-rbx/ocale`, `@bedrock-rbx/state-s3`, `@bedrock-rbx/actions`) needs a
  `pnpm change` intent, or CI fails. See [Releases](#releases) below.
- **Public API examples.** Exported symbols carry JSDoc `@example` blocks
  ([ADR-005](./docs/adr/005-jsdoc-example-testing.md)).
- **Config parity review.** For schema and config-authoring changes, include the
  [TS/Luau checklist](./packages/bedrock/CLAUDE.md#tsluau-config-parity-review)
  among the standards sources supplied to `/code-review`. In the Standards
  reviewer brief, require reading that checklist and reporting its parity result
  even when there are no findings. The review skill is vendored; this repository
  owns the policy and its discovery instructions here.

## Local setup

If you want to run things locally (or to run the prompt yourself before sharing
it):

```bash
git clone https://github.com/christopher-buss/bedrock.git
cd bedrock
pnpm install
pnpm build
pnpm test
```

| Command                  | Purpose                                 |
| ------------------------ | --------------------------------------- |
| `pnpm test`              | Vitest                                  |
| `pnpm lint`              | ESLint (auto-fix on)                    |
| `pnpm typecheck`         | TypeScript check across the workspace   |
| `pnpm build`             | Build all packages                      |
| `pnpm gen:example-tests` | Regenerate tests from `@example` JSDoc  |
| `pnpm mutate:changed`    | Stryker mutation tests on changed files |

The pre-commit hook (managed by
[hk](./docs/adr/013-hk-git-hook-manager-with-differentiated-gating.md)) runs
lint, typecheck, test, and build.

hk hooks install once for each machine, not once for each clone. Run this from
inside the clone, because hk reads `hk.pkl` to decide which events to register:

```bash
hk install --global --mise
```

That writes `pre-commit`, `pre-push`, `commit-msg` and `post-merge` into
`~/.gitconfig`. Git 2.54 or newer reads them for every repository on the
machine, including every worktree; on older Git the command exits with an error,
and `hk install --mise` is the per-clone fallback.

Two properties worth knowing. A later `hk install --global` in a different hk
project replaces the whole set with that project's events, so a machine holding
several hk projects needs the run that covers all of them. And the global hooks
run whatever the repository you are standing in declares, so they carry that
repository's `hk.pkl` commands, not this one's. A repository with no `hk.pkl` is
a silent no-op.

## Releases

Versioning and publishing run on
[pnpm's built-in release management](https://pnpm.io/versioning) (see
[ADR-029](./docs/adr/029-pnpm-native-versioning.md)). The three published
packages — `@bedrock-rbx/core`, `@bedrock-rbx/ocale` and `@bedrock-rbx/state-s3`
— are a _fixed_ group: they share one version number and release together.

`@bedrock-rbx/actions` is versioned too, on a line of its own. It is private, so
it never reaches npm, but it carries a version, a changelog and an
`actions-v<x.y.z>` tag, because that tag is what consumers pin their workflows
to. It is not in the fixed group and depends on no published package, so it
moves only when an intent names it.

**Every PR that changes a versioned package must record a change intent.** A CI
check fails the PR otherwise. Add one with:

```bash
pnpm change
```

Pick the affected packages and the semver level, and write a summary — it
becomes the `CHANGELOG.md` entry, so phrase it for someone _installing_ the
package, not for the diff. Pre-1.0, never pick `major`: a breaking change is a
`minor`, everything else is a `patch`.

A change is breaking only when a consumer who upgrades and changes nothing gets
an error or different behaviour from code or config that worked before:

- an export, option, CLI flag or config key is removed or renamed;
- a function signature, return shape or error class changes incompatibly;
- an interface that consumers implement (a Driver, a port) gains a required
  member;
- a default changes what a run does, or a run that succeeded now fails;
- the State or config contract changes incompatibly.

A new member on a union that consumers read (`ProgressEvent`, `Operation`, an
error union) is **never** breaking, even when it makes an exhaustive `switch`
fail to type-check. Unions grow with features; exhaustive consumers opt into
that work. New exports, optional fields and optional methods are not breaking
either. Mark the intent `patch`. A major update of a dependency is not breaking
by itself; judge it by what consumers of our package see.

Start the summary of every `minor` intent with `**Breaking:**` and say what the
consumer must change.

For a change that genuinely needs no release (a comment, a test-only tweak on a
published package), record that decision explicitly:

```bash
pnpm change --bump none @bedrock-rbx/core
```

Preview what the pending intents will produce at any time with
`pnpm change status`.

Renovate automation retains this explicit-intent policy. It generates
per-package `patch` intents for compatible runtime and `tsdown` updates and
`none` intents for allowlisted development tooling. Ambiguous changes still
require a human intent. The [operator guide](packages/change-intents/README.md)
documents enablement, manual overrides and recovery; the writer is not enabled
merely by merging its code.

PRs that touch nothing versioned (docs, CI, the remaining private packages) do
not need an intent; the check passes without one.

### How a release happens

1. Change intents accumulate under `.changeset/` on `main` as PRs merge.
2. The `Release` workflow opens (and keeps refreshing) a
   **`ci: version packages`** PR that applies the version bumps and writes the
   changelogs.
3. Merging that PR publishes the packages to npm, pushes their git tags, and
   triggers the production docs deploy. Releasing is therefore a deliberate act:
   merge the Version PR when you want a release to go out.

If that release moved `@bedrock-rbx/actions`, the same workflow also cuts
`actions-v<x.y.z>` and dispatches `Release actions`, which bundles the action,
bakes the `dist/` onto the tag, force-moves the `actions-v<major>` alias, and
cuts a GitHub Release so the tag consumers pin is visible on the Releases page.
Nothing here is hand-tagged: the version comes from the intent, and the tag
comes from the version.

### Prereleases

Betas and release candidates ship from a
[release lane](https://pnpm.io/cli/lane). Move the whole fixed group onto it,
since pnpm rejects a split group:

```bash
pnpm lane beta --filter @bedrock-rbx/core --filter @bedrock-rbx/ocale --filter @bedrock-rbx/state-s3
```

Merge that in a PR. Each Version PR then releases `X.Y.Z-beta.N`, published
under the `beta` npm dist-tag as a GitHub prerelease, with no docs deploy.
`latest`, the docs site and an unpinned `rokit add` stay on the last stable
version.

To graduate, run the same command with `main` in place of `beta`. The next
Version PR releases the stable version from every intent the lane collected.

Choose the lane name before the first prerelease: pnpm keeps the identifier the
version already carries, so switching from `beta` to `rc` part-way still
releases `-beta.N`.

## Code of conduct

By participating in Discussions, issues, or PRs, you agree to the
[Code of Conduct](./CODE_OF_CONDUCT.md).
