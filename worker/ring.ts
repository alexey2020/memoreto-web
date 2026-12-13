/**
 * Кольцо Pebble Index 01: приложение Pebble шлёт вебхук на личную ссылку /ring/<секрет>
 * (https://developer.repebble.com/index-01/webhooks/). Текст тут же шифруется в хранилище аккаунта (space.ts).
 * Звук не нужен: если его прислали, отбрасываем.
 */
import type { Objects } from "./space";

const MAX_BODY = 8_000_000;
export const MAX_TEXT = 1000;

/** Куда ведёт ссылка: имя хранилища аккаунта. Отдельно от него, чтобы ссылка пережила смену кода. */
export class Link {
  constructor(private ctx: { storage: { get<T>(key: string): Promise<T | undefined>; put(e: Record<string, unknown>): Promise<void>; deleteAll(): Promise<void> } }) {}

  async fetch(req: Request): Promise<Response> {
    if (req.method === "PUT") await this.ctx.storage.put({ space: await req.text() });
    if (req.method === "DELETE" && (await this.ctx.storage.get("space")) === (await req.text())) await this.ctx.storage.deleteAll();
    return new Response((await this.ctx.storage.get<string>("space")) ?? "");
  }
}

export const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, "0")).join("");

async function transcript(req: Request): Promise<string> {
  const type = req.headers.get("Content-Type") ?? "";
  if (type.includes("json")) return String(((await req.json()) as { transcription?: unknown }).transcription ?? "");
  if (!/multipart\/form-data|x-www-form-urlencoded/.test(type)) return req.text();
  const t = (await req.formData()).get("transcription");
  return typeof t === "string" ? t : "";
}

export async function acceptRing(req: Request, link: string, env: { LINK: Objects; SPACE: Objects }): Promise<Response> {
  if (Number(req.headers.get("Content-Length") ?? 0) > MAX_BODY) return new Response(null, { status: 413 });
  const hash = await sha(link);
  const space = await (await env.LINK.get(env.LINK.idFromName(hash)).fetch(new Request("https://link/"))).text();
  if (!space) return Response.json({ error: "unknown link" }, { status: 404 });
  const test = req.headers.get("X-Index-Test") === "true" || req.headers.get("X-Index-Trigger") === "test-event";
  const body = (await transcript(req).catch(() => "")).replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
  if (!test && !body) return Response.json({ ok: true, saved: 0 });
  const id = (await sha(`${link} ${req.headers.get("X-Index-Delivery") ?? crypto.randomUUID()}`)).slice(0, 32);
  return env.SPACE.get(env.SPACE.idFromName(space)).fetch(new Request("https://space/mail", { method: "POST", body: JSON.stringify({ link: hash, id, text: body, test }) }));
}
