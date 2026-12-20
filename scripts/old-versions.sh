#!/bin/bash
# Код прежних версий для проверки test/olddata.test.ts: scripts/old-versions.sh live=<коммит> test=<коммит>
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf old-versions
for V in "$@"; do
  mkdir -p "old-versions/${V%%=*}"
  git archive "${V#*=}" src | tar -x -C "old-versions/${V%%=*}"
done
