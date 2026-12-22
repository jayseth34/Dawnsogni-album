#!/usr/bin/env bash
# Build the Angular app and publish it to the gh-pages branch,
# keeping content.json and media/ (managed from the admin dashboard) untouched.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
npm ci
npx ng build --base-href ./
WT="$(mktemp -d)"
git fetch origin gh-pages
git worktree add "$WT" origin/gh-pages
cd "$WT"
find . -maxdepth 1 -type f \( -name '*.js' -o -name '*.css' -o -name 'index.html' \) ! -name 'media.js' -delete
node "$ROOT/scripts/sw-precache.mjs" "$ROOT/dist/dawnsogni/browser"
cp -r "$ROOT/dist/dawnsogni/browser/." .
# link-preview pages for every album and song (the admin also rewrites them on Publish)
node "$ROOT/scripts/share-pages.mjs" . "https://jayseth34.github.io/Dawnsogni-album/"
git add -A
git commit -m "Deploy site" || true
git push origin HEAD:gh-pages
cd "$ROOT" && git worktree remove "$WT" --force
