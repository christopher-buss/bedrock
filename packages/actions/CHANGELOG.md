# @bedrock-rbx/actions

## 0.1.5

### Patch Changes

- The deploy composite now names its commit-back action by a full commit SHA, so it runs in repos that require SHA-pinned actions.

## 0.1.4

### Patch Changes

- The deploy action's `gist-token` input is now optional. Only gist-backed state reads it, so omit it when you use another state backend, such as `@bedrock-rbx/state-s3`.

- Update dependencies:
  - tsdown: 0.23.7 → 0.23.10

## 0.1.3

### Patch Changes

- Update dependencies:
  - actions/create-github-app-token: 3.2.0 → 3.3.0

- Add an `allow-spend` input to the deploy action. When it is `true`, the action passes `--allow-spend` to `bedrock deploy`, so badge creates past the free daily quota are paid for up to the environment's `spendLimit`. It defaults to `false`, so a copied workflow never spends Robux.

- The deploy action starts the deploy command with `exec`, so a cancelled or timed-out job sends its signal to Bedrock, which then saves State before it exits.

- Update dependencies:
  - tsdown: 0.23.4 → 0.23.7

- Stop the deploy action from running an unrelated npm package when the Bedrock CLI is not installed, and pass every input to the deploy step through the environment.

## 0.1.2

### Patch Changes

- Rebuild the bundled action against `undici` 6.29.1, clearing the undici advisories flagged in the previously bundled 6.27.0.

- Rebuild the bundled action with tsdown 0.23.1. Behaviour is unchanged.
