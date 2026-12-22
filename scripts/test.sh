#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
for file in src/*.js scripts/*.cjs; do
  node --check "$file"
done
node --test --test-concurrency=2 tests/{analysis,atlas,backup,blocks,check,community,feedback,ink-view,jamo,lab,training}.cjs
node tests/atlas.cjs same
