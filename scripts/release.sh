#!/bin/bash
# Людям, на my.memoreto.me: ветка main, без функций в работе. Запускать только по решению автора.
# Готовую функцию сначала влить: git merge --no-ff feature/… и удалить её ветку.
# Вернуть прежнюю версию: npx wrangler rollback --env=""
set -euo pipefail
cd "$(dirname "$0")/.."
[ "$(git branch --show-current)" = main ] || { echo "Перейдите на ветку main"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Есть незакоммиченные изменения"; exit 1; }
git merge-base --is-ancestor main test || { echo "Этих изменений ещё не было на тестовой версии: сначала npm run deploy и проверка"; exit 1; }
npm run typecheck
trap 'rm -rf old-versions' EXIT
./scripts/old-versions.sh live=refs/tags/live
npm test
node -p 'Date.now()' > release.txt
npm run build
npx wrangler deploy --env=""
git commit -qm "Выложено людям" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" release.txt
git tag -f live > /dev/null
echo "Выложено на https://my.memoreto.me"
