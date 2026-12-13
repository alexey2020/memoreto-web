/**
 * Сервер не отдаёт страницу без защиты, хранит зашифрованные записи (space.ts), будит устройства
 * по их просьбе (bell.ts) и считает, сколько их за день (visits.ts).
 * Содержимого дел он не получает. Исключения — нейропохвала (praise.ts) и нейроразбор (parse.ts), если человек сам их включил, и то, что он
 * сам написал автору (feedback.ts).
 */
import { Bell, type BellEnv } from "./bell";
import { deliver, LETTERS, MAX_BODY, readLetter, type FeedbackEnv } from "./feedback";
import { parse, PARSES, readPhrase } from "./parse";
import { ask, Ration, readAsk } from "./praise";
import { acceptRing, Link, sha } from "./ring";
import { Space, type Objects } from "./space";
import { Visits } from "./visits";
import { publicKey } from "./push";

export interface Env extends BellEnv, FeedbackEnv {
  ASSETS: { fetch(req: Request): Promise<Response> };
  BELL: Objects;
  VISITS: Objects;
  SPACE: Objects;
  LINK: Objects;
  RATION: Objects;
  /** Нет ключа — нейропохвалы нет, страница обходится готовыми фразами */
  ANTHROPIC_API_KEY?: string;
  /** Сколько запросов к синхронизации с одного адреса в минуту; новых хранилищ — отдельно и намного меньше */
  SYNC_RATE?: Limiter;
  NEW_RATE?: Limiter;
}

/** По http браузер выключает шифрование, а саму страницу в чужой сети можно подменить */
export const secureUrl = (address: string): string | null => {
  const url = new URL(address);
  if (url.protocol !== "http:" || url.hostname === "localhost") return null;
  url.protocol = "https:";
  return url.href;
};

interface Limiter { limit(o: { key: string }): Promise<{ success: boolean }> }

export const visits = (env: Env) => env.VISITS.get(env.VISITS.idFromName("all"));

const tooMany = async (limiter: Limiter | undefined, req: Request) => !!limiter && !(await limiter.limit({ key: req.headers.get("CF-Connecting-IP") ?? "-" })).success;

/** Синхронизация: пропуск превращаем в имя хранилища и дальше не передаём */
async function sync(req: Request, env: Env, url: URL): Promise<Response> {
  if (req.headers.get("Origin") !== url.origin) return new Response(null, { status: 403 });
  // У WebSocket заголовков не задать, пропуск приходит как «протокол»: в адрес, а значит и в журналы, он не попадает
  const token = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get("Authorization") ?? "")?.[1] ?? /^memoreto, ?([0-9a-f]{64})$/.exec(req.headers.get("Sec-WebSocket-Protocol") ?? "")?.[1];
  if (!token) return new Response(null, { status: 401 });
  if (await tooMany(env.SYNC_RATE, req)) return new Response(null, { status: 429 });
  const hash = await sha(token);
  const space = env.SPACE.get(env.SPACE.idFromName(hash));
  if (req.method === "POST") {
    const body = await req.text();
    if (body.length > 3_000_000) return new Response(null, { status: 413 });
    if (/"create":true/.test(body) && (await tooMany(env.NEW_RATE, req))) return new Response(null, { status: 429 });
    if (url.pathname === "/api/sync/ring") {
      // Саму ссылку не сохраняем, только её хеш
      let b: { link?: string | null };
      try { b = JSON.parse(body); } catch { return new Response(null, { status: 400 }); }
      const link = typeof b.link === "string" ? await sha(b.link) : null;
      const res = await space.fetch(new Request(url, { method: "POST", body: JSON.stringify({ ...b, link }) }));
      if (!res.ok) return res;
      const { old } = (await res.json()) as { old?: string };
      if (old) await env.LINK.get(env.LINK.idFromName(old)).fetch(new Request("https://link/", { method: "DELETE", body: hash }));
      if (link) await env.LINK.get(env.LINK.idFromName(link)).fetch(new Request("https://link/", { method: "PUT", body: hash }));
      return Response.json({});
    }
    return space.fetch(new Request(url, { method: "POST", body }));
  }
  if (req.headers.get("Upgrade") === "websocket") return space.fetch(new Request(url, { headers: { Upgrade: "websocket" } }));
  return space.fetch(new Request(url, { method: req.method }));
}

/** Не кончился ли дневной лимит: «имя?person=…&day=…» */
async function within(req: Request, env: Env, ration: string): Promise<boolean> {
  const [name, query] = ration.split("?");
  return (await env.RATION.get(env.RATION.idFromName(name)).fetch(new Request(`https://ration/?${query ?? ""}`, { method: "POST", body: req.headers.get("CF-Connecting-IP") ?? "-" }))).ok;
}

/** Сообщение автору */
async function feedback(req: Request, env: Env, url: URL): Promise<Response> {
  if (req.headers.get("Origin") !== url.origin) return new Response(null, { status: 403 });
  const size = Number(req.headers.get("Content-Length"));
  if (!size || size > MAX_BODY) return new Response(null, { status: 413 });
  let letter;
  try { letter = await readLetter(await req.formData()); } catch { letter = null; }
  if (!letter) return new Response(null, { status: 400 });
  if (!env.FEEDBACK_TOKEN || !env.FEEDBACK_CHAT) return new Response(null, { status: 503 });
  if (!(await within(req, env, `feedback?person=${LETTERS.person}&day=${LETTERS.day}`))) return new Response(null, { status: 429 });
  const done = await deliver(env.FEEDBACK_TOKEN, env.FEEDBACK_CHAT, letter);
  return done.text ? Response.json({ shots: done.shots }) : new Response(null, { status: 502 });
}

/** Общее для нейрофункций: свой ли запрос, понятен ли он, есть ли ключ и не кончился ли лимит */
async function neuro<T>(req: Request, env: Env, url: URL, max: number, read: (x: unknown) => T | null, ration: string, run: (key: string, x: T) => Promise<object | null>): Promise<Response> {
  if (req.headers.get("Origin") !== url.origin) return new Response(null, { status: 403 });
  const body = await req.text();
  if (body.length > max) return new Response(null, { status: 413 });
  let x;
  try { x = read(JSON.parse(body)); } catch { x = null; }
  if (!x) return new Response(null, { status: 400 });
  if (!env.ANTHROPIC_API_KEY) return new Response(null, { status: 503 });
  if (!(await within(req, env, ration))) return new Response(null, { status: 429 });
  const out = await run(env.ANTHROPIC_API_KEY, x);
  return out ? Response.json(out, { headers: { "Cache-Control": "no-store" } }) : new Response(null, { status: 502 });
}

const praise = (req: Request, env: Env, url: URL) => neuro(req, env, url, 2000, readAsk, "all", async (key, a) => {
  // Для статистики — только общее число за день, и то если человек её не выключил; сбой счётчика похвале не мешает
  if (!url.searchParams.has("uncounted")) await visits(env).fetch(new Request("https://visits/praise", { method: "POST" })).catch(() => {});
  const text = await ask(key, a);
  return text === null ? null : { text };
});

const phrase = (req: Request, env: Env, url: URL) => neuro(req, env, url, 6000, readPhrase, `parse?person=${PARSES.person}&day=${PARSES.day}`, parse);

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === "/api/bell/key" && req.method === "GET") return Response.json({ key: publicKey(env.VAPID_KEY) });
  if (/^\/api\/sync(\/times|\/live|\/ring)?$/.test(url.pathname)) return sync(req, env, url);
  if (url.pathname === "/api/praise" && req.method === "POST") return praise(req, env, url);
  if (url.pathname === "/api/feedback" && req.method === "POST") return feedback(req, env, url);
  if (url.pathname === "/api/parse" && req.method === "POST") return phrase(req, env, url);
  if ((url.pathname === "/api/visit" || url.pathname === "/api/used") && req.method === "POST") {
    if (req.headers.get("Origin") !== url.origin) return new Response(null, { status: 403 });
    if (Number(req.headers.get("Content-Length") ?? 0) > 100) return new Response(null, { status: 413 });
    return visits(env).fetch(req);
  }
  if (url.pathname !== "/api/bell" || !["PUT", "POST", "DELETE"].includes(req.method)) return new Response(null, { status: 404 });
  // Чужой сайт не может слать запросы от имени страницы
  if (req.headers.get("Origin") !== url.origin) return new Response(null, { status: 403 });
  const token = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get("Authorization") ?? "")?.[1];
  if (!token) return new Response(null, { status: 401 });
  if (Number(req.headers.get("Content-Length") ?? 0) > 20_000) return new Response(null, { status: 413 });
  return env.BELL.get(env.BELL.idFromName(token)).fetch(req);
}

export { Bell, Link, Ration, Space, Visits };
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const to = secureUrl(req.url);
    if (to) return new Response(null, { status: 301, headers: { Location: to } });
    const url = new URL(req.url);
    const link = /^\/ring\/([0-9a-f]{64})$/.exec(url.pathname)?.[1];
    if (link) {
      if (req.method !== "POST") return new Response("This link is for the Pebble app: paste it in the webhook settings.\nЭто ссылка для приложения Pebble: вставьте её в настройках вебхука.", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
      return (await tooMany(env.SYNC_RATE, req)) ? new Response(null, { status: 429 }) : acceptRing(req, link, env);
    }
    return url.pathname.startsWith("/api/") ? api(req, env, url) : env.ASSETS.fetch(req);
  },
};
