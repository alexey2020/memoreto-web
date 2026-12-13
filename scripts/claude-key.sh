#!/bin/bash
# Ключ Claude для нейропохвалы. Вводится скрыто и уходит только в Cloudflare.
set -euo pipefail
cd "$(dirname "$0")/.."
read -rsp "Ключ Claude API (sk-ant-…): " KEY
echo
case "$KEY" in sk-ant-*) ;; *) echo "Это не похоже на ключ Claude, ничего не сохранено."; exit 1 ;; esac
printf '%s' "$KEY" | npx wrangler secret put ANTHROPIC_API_KEY
