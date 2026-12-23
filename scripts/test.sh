#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
for file in src/*.js scripts/*.cjs; do
  node --check "$file"
done
node --test --test-concurrency=2 tests/{seri,analysis,app,atlas,backup,blocks,build,check,coach,community,corpus,feedback,focus,ink-view,jamo,lab,research,restore,scene,training}.cjs
node scripts/check-letters.cjs
node tests/variants.cjs
node tests/atlas.cjs same
