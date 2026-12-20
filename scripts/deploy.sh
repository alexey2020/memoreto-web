#!/bin/bash
# Тестовая версия, test.memoreto.me: main и все функции в работе (ветки feature/…) вместе.
# Ветка test каждый раз собирается заново, руками в ней ничего не правим. Людям выкладывает scripts/release.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain)" ] || { echo "Сначала закоммитьте изменения"; exit 1; }
BACK=$(git branch --show-current)
# Что на тестовой сейчас: новая сборка должна открыть эти данные. Не выложилось — ветка test останется прежней
WAS=$(git rev-parse refs/heads/test)
trap 'rm -rf old-versions; git merge --abort 2>/dev/null || true; git checkout -qf "$BACK"; [ -n "${OK:-}" ] || git branch -qf test "$WAS"' EXIT
git checkout -q -B test main
for F in $(git for-each-ref --format='%(refname:short)' refs/heads/feature/); do
  echo "+ $F"
  # Пересечения, которые уже разбирали, git помнит (rerere) и решает сам; новое останавливает выкладку
  git -c rerere.enabled=true -c rerere.autoupdate=true merge -q --no-edit "$F" || { [ -z "$(git ls-files -u)" ] && git commit -q --no-edit; } || { echo "$F не сливается с остальными: влейте в неё main или один раз разберите пересечения вручную"; exit 1; }
done
npm run typecheck
./scripts/old-versions.sh live=refs/tags/live test="$WAS"
npm test
# Свой значок и имя, чтобы не путать с версией для людей
cp test-version/* public/
# Время версии хранится в коде: поэтому из одного кода у всех получаются одинаковые файлы
node -p 'Date.now()' > release.txt
npm run build
npx wrangler deploy --env test
git commit -qm "Тестовая версия" release.txt public
OK=1
echo "Выложено на https://test.memoreto.me"
