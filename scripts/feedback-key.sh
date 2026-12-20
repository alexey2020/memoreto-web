#!/bin/bash
# Обратная связь: какой бот и кому пишет. Для тестовой версии: scripts/feedback-key.sh test
# Токен вводится скрыто и уходит только в Telegram (проверка) и в Cloudflare.
set -euo pipefail
cd "$(dirname "$0")/.."
read -rsp "Токен бота (из @BotFather): " TOKEN
echo
[[ "$TOKEN" =~ ^[0-9]{6,}:[A-Za-z0-9_-]{30,}$ ]] || { echo "Это не похоже на токен бота, ничего не сохранено."; exit 1; }
read -rp "Ваш @username или числовой id в Telegram: " WHO
WHO="${WHO#@}"
if [[ "$WHO" =~ ^[0-9]+$ ]]; then CHAT="$WHO"
elif [[ "$WHO" =~ ^[A-Za-z0-9_]{4,32}$ ]] && [ -d ../reminder-bot ]; then
  # Номер чата есть в базе бота: вы ему писали
  CHAT=$(cd ../reminder-bot && npx wrangler d1 execute reminder-bot --remote --json --command "SELECT id FROM users WHERE lower(username) = lower('$WHO')" | node -e 'let s="";process.stdin.on("data",(c)=>s+=c).on("end",()=>console.log(JSON.parse(s)[0]?.results?.[0]?.id ?? ""))')
else CHAT=""; fi
[ -n "$CHAT" ] || { echo "Не нашёл такого человека, ничего не сохранено. Введите числовой id."; exit 1; }

# Токен передаём через ввод, а не в команде: иначе его видно в списке процессов
printf '%s' "$TOKEN" | CHAT="$CHAT" TEST="${1:-}" node -e '
let s = ""; process.stdin.on("data", (c) => (s += c)).on("end", async () => {
  const res = await fetch(`https://api.telegram.org/bot${s}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: process.env.CHAT, text: "✅ Сюда будут приходить отзывы " + (process.env.TEST ? "с тестовой версии Memoreto." : "из веб-версии Memoreto.") }) }).catch(() => null);
  const r = await res?.json().catch(() => null);
  if (!r?.ok) { console.log("Telegram не принял сообщение:", r?.description ?? "нет связи", "— ничего не сохранено."); process.exit(1); }
});'
printf '%s' "$TOKEN" | CHAT="$CHAT" node -e 'let s="";process.stdin.on("data",(c)=>s+=c).on("end",()=>process.stdout.write(JSON.stringify({FEEDBACK_TOKEN:s,FEEDBACK_CHAT:process.env.CHAT})))' | npx wrangler secret bulk --env="${1:-}"
echo "Готово: проверочное сообщение уже у вас в Telegram."
