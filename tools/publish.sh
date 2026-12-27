#!/usr/bin/env bash
# Build the page and put it online: web/dist becomes the gh-pages branch.
set -e
cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain)" ] || { echo "Commit your changes first."; exit 1; }
bash tools/build-web.sh
touch web/dist/.nojekyll
export GIT_INDEX_FILE="$PWD/.git/pages-index"; rm -f "$GIT_INDEX_FILE"
git --work-tree=web/dist add -A -f . 2>/dev/null
commit=$(git commit-tree "$(git write-tree)" -p origin/gh-pages -m "Built page")
rm -f "$GIT_INDEX_FILE"; unset GIT_INDEX_FILE
git push origin main "$commit:refs/heads/gh-pages"
