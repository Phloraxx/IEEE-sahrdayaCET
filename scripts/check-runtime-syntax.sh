#!/usr/bin/env bash
set -euo pipefail

# Check every runtime script in parallel: sequentially this was one of the
# slower parts of the fast path.
#
# The live scripts: the audit harness, release-gate runners and deploy tooling.
find scripts tests/ci src/server/jobs server.mjs -type f \( -name '*.js' -o -name '*.mjs' \) -print0 \
  | xargs -0 -P 8 -n 1 node --check

while IFS= read -r -d '' file; do
  bash -n "$file"
done < <(find scripts -type f -name '*.sh' -print0)

echo "Runtime script syntax checks passed."
