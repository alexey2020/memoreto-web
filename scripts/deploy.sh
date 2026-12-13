#!/bin/bash
# Проверки, сборка и выкладка. Время версии записывается в release.txt и коммитится вместе с кодом:
# поэтому из одного и того же кода у всех получаются одинаковые файлы.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run typecheck
npm test
node -p 'Date.now()' > release.txt
npm run build
npx wrangler deploy
echo "Закоммитьте release.txt: он часть выложенной версии."
