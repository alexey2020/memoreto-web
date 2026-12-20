/**
 * Обратная связь: сообщение со скриншотами уходит автору в Telegram. На сервере не сохраняется и в журналы не попадает.
 * Секреты FEEDBACK_TOKEN (бот, который пишет) и FEEDBACK_CHAT (кому) задаёт scripts/feedback-key.sh.
 */
export interface FeedbackEnv { FEEDBACK_TOKEN?: string; FEEDBACK_CHAT?: string }

/** Сообщений в сутки: с одного адреса и на всех вместе */
export const LETTERS = { person: 10, day: 200 };
export const MAX_LETTER = 3000;
export const MAX_CONTACT = 200;
export const MAX_SHOTS = 5;
const MAX_SHOT = 3_000_000;
/** Всё сообщение целиком, вместе с картинками */
export const MAX_BODY = MAX_SHOTS * MAX_SHOT + 50_000;

export interface Letter { text: string; contact: string; about: string; shots: Blob[] }

/** Берём только известные поля; картинки — только JPEG: другие страница не шлёт */
export async function readLetter(form: FormData): Promise<Letter | null> {
  const field = (name: string) => { const v = form.get(name); return typeof v === "string" ? v.trim() : ""; };
  const text = field("text");
  const contact = field("contact").replace(/\s+/g, " ");
  const shots = form.getAll("shot") as (File | string)[];
  if (text.length > MAX_LETTER || contact.length > MAX_CONTACT || shots.length > MAX_SHOTS || (!text && !shots.length)) return null;
  const out: Blob[] = [];
  for (const s of shots) {
    if (typeof s === "string" || s.size > MAX_SHOT) return null;
    const bytes = new Uint8Array(await s.arrayBuffer());
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
    out.push(new Blob([bytes], { type: "image/jpeg" }));
  }
  const lang = /^(ru|en|eo)$/.exec(field("lang"))?.[0] ?? "?";
  const built = Number(field("version"));
  const version = Number.isFinite(built) && built > 0 && built < 8e15 ? new Date(built).toISOString().slice(0, 16).replace("T", " ") : "?";
  return { text, contact, about: `язык ${lang}, версия ${version} UTC`, shots: out };
}

/** Без разметки: текст человека показываем как есть */
export const letterText = (l: Letter, test = false) => `${test ? "🧪 Отзыв с тестовой версии" : "💬 Отзыв из веб-версии"}\n\n${l.text || "(без текста, только скриншоты)"}\n\n${l.contact ? `Как связаться: ${l.contact}` : "Контакт не оставили."}\n${l.about}`;

/** text — дошёл ли текст, shots — дошли ли скриншоты */
export async function deliver(token: string, chat: string, l: Letter, test = false): Promise<{ text: boolean; shots: boolean }> {
  const call = async (method: string, fields: Record<string, string | Blob>) => {
    const body = new FormData();
    body.set("chat_id", chat);
    for (const [k, v] of Object.entries(fields)) typeof v === "string" ? body.set(k, v) : body.set(k, v, "screenshot.jpg");
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: "POST", body, signal: AbortSignal.timeout(30_000) });
      if (res.ok) return true;
      console.error("feedback", method, res.status);
    } catch {
      // Саму ошибку не пишем: в ней бывает адрес с токеном
      console.error("feedback", method, "network");
    }
    return false;
  };
  if (!(await call("sendMessage", { text: letterText(l, test), link_preview_options: '{"is_disabled":true}' }))) return { text: false, shots: false };
  if (!l.shots.length) return { text: true, shots: true };
  if (l.shots.length === 1) return { text: true, shots: await call("sendPhoto", { photo: l.shots[0] }) };
  return {
    text: true,
    shots: await call("sendMediaGroup", {
      media: JSON.stringify(l.shots.map((_, i) => ({ type: "photo", media: `attach://shot${i}` }))),
      ...Object.fromEntries(l.shots.map((s, i) => [`shot${i}`, s])),
    }),
  };
}
