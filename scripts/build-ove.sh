#!/usr/bin/env bash
# Build the open-vector-editor fork this app runs on, into vendor/ove.
#
# The app used to load the prebuilt npm package and rewrite it with ~57 string
# patches. Those patches are now source edits in the fork, so the editor is
# built from source instead. vendor/ove is a build artifact and is not in git:
# ove-fork.json pins which commit it came from.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
checkout="${OVE_FORK_CHECKOUT:-$(dirname "$here")/tg-oss}"
repo=$(node -p "require('$here/ove-fork.json').repo")
ref=$(node -p "require('$here/ove-fork.json').ref")

if [ ! -d "$checkout/.git" ]; then
  echo "[build-ove] cloning $repo -> $checkout"
  git clone "$repo" "$checkout"
fi

cd "$checkout"
if ! git cat-file -e "$ref^{commit}" 2>/dev/null; then
  echo "[build-ove] fetching $ref"
  git fetch --all --tags
fi
current=$(git rev-parse HEAD)
# The fork checkout doubles as the place fork work is done, so whatever branch
# it was on is put back at the end: a detached HEAD left behind is how commits
# end up orphaned.
was_on=$(git symbolic-ref --quiet --short HEAD || true)
restore_branch() { [ -n "${was_on:-}" ] && git -C "$checkout" checkout --quiet "$was_on"; }
trap restore_branch EXIT
if [ "$current" != "$ref" ]; then
  if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "[build-ove] $checkout has uncommitted changes and is not at the pinned ref." >&2
    echo "[build-ove] commit or stash them, or bump 'ref' in ove-fork.json to $current." >&2
    exit 1
  fi
  echo "[build-ove] checking out $ref"
  git checkout --quiet --detach "$ref"
fi

if [ ! -d node_modules ]; then
  echo "[build-ove] installing fork dependencies"
  yarn install --ignore-scripts
fi

echo "[build-ove] building packages/ove"
( cd packages/ove && npx vite build --config vite.config.ts --mode=umd )

mkdir -p "$here/vendor/ove"
cp dist/ove/index.umd.js dist/ove/ove.css "$here/vendor/ove/"
git -C "$checkout" rev-parse HEAD > "$here/vendor/ove/BUILT_FROM"
echo "[build-ove] vendor/ove updated from $(cat "$here/vendor/ove/BUILT_FROM")"
