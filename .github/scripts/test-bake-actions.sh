#!/usr/bin/env bash
# Exercise the real bake block against a throwaway repo; no network.
set -euo pipefail
cd "$(dirname "$0")/../.."
workflow=$(pwd)/.github/workflows/release-actions.yaml

test_root=$(cd "${TMPDIR:-/tmp}" && pwd -P)
test_dir=$(mktemp -d "$test_root/bake-actions.XXXXXX")
case "$test_dir" in "$test_root"/bake-actions.*) ;; *) exit 1 ;; esac
trap 'rm -rf "$test_dir"' EXIT

awk '
  $0 == "      - name: Bake dist and move tags" { found = 1; next }
  found && /^        run: \|$/ { block = 1; next }
  block && /^          / { sub(/^          /, ""); print; next }
  block && /^[[:space:]]*$/ { print; next }
  block { exit }
' "$workflow" > "$test_dir/bake.sh"
test -s "$test_dir/bake.sh"

export HK=0
export GIT_AUTHOR_NAME=bake-test GIT_AUTHOR_EMAIL=bake-test@example.invalid
export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
git init --bare -q "$test_dir/remote.git"
git init -q "$test_dir/checkout"
cd "$test_dir/checkout"
git config core.hooksPath /dev/null
git config tag.gpgSign false
git config commit.gpgSign false
mkdir -p packages/actions/deploy packages/actions/dist
echo 'name: commit-back' > packages/actions/action.yaml
printf '    steps:\n      uses: christopher-buss/bedrock/packages/actions@actions-v1\n' \
  > packages/actions/deploy/action.yaml
echo 'packages/actions/dist' > .gitignore
git add .
git commit -q -m release
export TAG=actions-v0.1.4
git tag "$TAG"
git remote add origin "$test_dir/remote.git"
git push -q origin "refs/tags/$TAG"
echo 'export default 1;' > packages/actions/dist/index.mjs

fail() { echo "FAIL: $*" >&2; exit 1; }

bash -euo pipefail "$test_dir/bake.sh"
pinned=$(git show "$TAG:packages/actions/deploy/action.yaml" | sed -n 's/.*packages\/actions@//p')
echo "Baked ref: $pinned"
[[ "$pinned" =~ ^([0-9a-f]{40})\ \#\ $TAG$ ]] || fail "nested ref is not a full SHA with a # $TAG comment"
sha=${BASH_REMATCH[1]}
git merge-base --is-ancestor "$sha" "$TAG" || fail "pinned SHA is not an ancestor of $TAG"
git cat-file -e "$sha:packages/actions/action.yaml" || fail "pinned SHA lacks the commit-back action.yaml"
git cat-file -e "$sha:packages/actions/dist/index.mjs" || fail "pinned SHA lacks dist"
test "$(git ls-remote origin refs/tags/actions-v0)" != '' || fail "alias did not move"
test "$(git rev-parse "$TAG")" = "$(git ls-remote origin refs/tags/actions-v0 | cut -f1)" ||
  fail "alias is not on the baked tag"
echo 'PASS: bake pins commit-back by a full SHA and moves both tags'

# Re-bake: the retry arrives on the baked tag with the same bundle.
git checkout -q --detach "$TAG"
before_head=$(git rev-parse HEAD)
before_refs=$(git ls-remote origin)
bash -euo pipefail "$test_dir/bake.sh"
test "$(git rev-parse HEAD)" = "$before_head" || fail "re-bake made a new commit"
test "$(git ls-remote origin)" = "$before_refs" || fail "re-bake moved a ref"
echo 'PASS: re-bake of a baked tag commits nothing and moves no ref'
