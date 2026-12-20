/**
 * Хранилище одного аккаунта: зашифрованные записи, раздаёт их устройствам с тем же кодом доступа.
 * Имя объекта — хеш пропуска. Ни ключа, ни кода, ни самого пропуска здесь нет.
 * Запись принимаем, только если устройство видело её последнюю версию: объединять правки умеет лишь оно.
 */
import { sealMail } from "../src/core/mail";
import type { BellEnv } from "./bell";

interface Stub { fetch(req: Request): Promise<Response> }
export interface Objects { idFromName(name: string): unknown; get(id: unknown): Stub }
export interface SpaceEnv extends BellEnv { BELL: Objects }
interface Socket { send(text: string): void; close(code?: number, reason?: string): void }
export interface SpaceCtx {
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put(entries: Record<string, unknown>): Promise<void>;
    deleteAll(): Promise<void>;
    sql: { databaseSize?: number; exec(query: string, ...args: (string | number)[]): { toArray(): Record<string, unknown>[] } };
  };
  acceptWebSocket(ws: Socket): void;
  getWebSockets(): Socket[];
}

/** base — версия, которую устройство видело на сервере; 0 — записи там ещё не было */
export interface Push { id: string; base: number; rev: number; at: number; blob: string }
export interface Change { id: string; rev: number; at: number; blob?: string }
/** made — когда хранилище создали: по нему устройство узнаёт, что оно уже другое */
export interface SyncReply { created: boolean; made: number; accepted: string[]; changes: Change[]; seq: number; more: boolean; bells: number; mail: Mail[]; tested: number }
/** Запись с кольца, зашифрованная открытым ключом аккаунта */
export interface Mail { id: string; at: number; blob: string }

export const LIMITS = { records: 20_000, /** Самая длинная заметка (MAX_NOTE), даже если каждый её знак займёт шесть байт */ blob: 420_000, push: 100, page: 200, /** Столько знаков отдаём за раз */ reply: 1_500_000, /** Байт на одно хранилище */ size: 480_000_000, bells: 20, sockets: 30, times: 500, mailHour: 30, mail: 500 };
const reply = (status: number, body: object = {}) => Response.json(body, { status });
const int = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
const validPush = (p: Push) =>
  !!p && /^[0-9a-f]{32}$/.test(p.id) && int(p.base) && int(p.rev) && p.rev > p.base && int(p.at) && typeof p.blob === "string" && p.blob.length <= LIMITS.blob && /^[A-Za-z0-9+/]+=*$/.test(p.blob);
interface RingSetup { link: string; key: string; notify: boolean }
const TOKEN = /^[0-9a-f]{64}$/;

export class Space {
  constructor(private ctx: SpaceCtx, private env: SpaceEnv) {}

  private sql = (q: string, ...args: (string | number)[]) => this.ctx.storage.sql.exec(q, ...args).toArray();

  async fetch(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    const exists = !!(await this.ctx.storage.get("made"));
    const b = req.method === "POST" ? ((await req.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (req.method === "POST" && !b) return reply(400);

    if (path === "/api/sync" && req.method === "POST") {
      if (!exists && b!.create !== true) return reply(404);
      return this.sync(b!, !exists);
    }
    if (!exists) return reply(404);
    if (path === "/api/sync" && req.method === "DELETE") return this.remove(new URL(req.url).searchParams.has("bells"));
    if (path === "/mail" && req.method === "POST") return this.mail(b!);
    if (path === "/api/sync/ring" && req.method === "POST") return this.ring(b!);
    if (path === "/api/sync/times" && req.method === "POST") return this.times(b!);
    if (path === "/api/sync/live" && req.headers.get("Upgrade") === "websocket") return this.live();
    return reply(404);
  }

  private async sync(b: Record<string, unknown>, create: boolean): Promise<Response> {
    const { storage } = this.ctx;
    const since = b.since;
    const push = b.push as Push[];
    if (!int(since) || !Array.isArray(push) || push.length > LIMITS.push || !push.every(validPush)) return reply(400);
    let seq = (await storage.get<number>("seq")) ?? 0;
    if (create) {
      this.sql(`CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, rev INTEGER NOT NULL, seq INTEGER NOT NULL, at INTEGER NOT NULL, blob TEXT NOT NULL)`);
      this.sql(`CREATE INDEX IF NOT EXISTS records_seq ON records (seq)`);
      this.sql(`CREATE TABLE IF NOT EXISTS mail (id TEXT PRIMARY KEY, at INTEGER NOT NULL, blob TEXT NOT NULL)`);
      await storage.put({ made: Date.now(), seq: 0, bells: [], times: [] });
    }
    const before = seq;
    const accepted: string[] = [];
    let count = push.length ? Number(this.sql(`SELECT COUNT(*) AS n FROM records`)[0].n) : 0;
    for (const p of push) {
      const old = this.sql(`SELECT rev, blob FROM records WHERE id = ?`, p.id)[0];
      // Ответ на прошлую попытку не дошёл, и устройство прислало то же самое
      if (old && old.rev === p.rev && old.blob === p.blob) {
        accepted.push(p.id);
        continue;
      }
      if (((old?.rev as number) ?? 0) !== p.base) continue;
      if ((!old && ++count > LIMITS.records) || (storage.sql.databaseSize ?? 0) > LIMITS.size) return reply(507);
      this.sql(`INSERT OR REPLACE INTO records (id, rev, seq, at, blob) VALUES (?, ?, ?, ?, ?)`, p.id, p.rev, ++seq, p.at, p.blob);
      accepted.push(p.id);
    }
    if (seq !== before) {
      await storage.put({ seq });
      this.tell();
    }
    // Записи с кольца, которые устройство уже превратило в дела: текст стираем, номер оставляем на случай повтора
    const ring = await storage.get<RingSetup>("ring");
    if (ring && Array.isArray(b.ack)) for (const id of (b.ack as unknown[]).slice(0, LIMITS.mail)) if (typeof id === "string") this.sql(`UPDATE mail SET blob = '' WHERE id = ?`, id);
    // Длинные записи отдаём частями: сначала смотрим, сколько поместится, и хотя бы одну — всегда
    const sizes = this.sql(`SELECT seq, LENGTH(blob) AS n FROM records WHERE seq > ? ORDER BY seq LIMIT ${LIMITS.page + 1}`, since);
    let total = 0;
    const fits = sizes.slice(0, LIMITS.page).filter((r, i) => (total += r.n as number) <= LIMITS.reply || !i);
    const page = fits.length ? this.sql(`SELECT id, rev, seq, at, blob FROM records WHERE seq > ? AND seq <= ? ORDER BY seq`, since, fits.at(-1)!.seq as number) : [];
    const mine = new Set(accepted);
    return reply(200, {
      created: create,
      made: (await storage.get<number>("made"))!,
      accepted,
      changes: page.map((r) => ({ id: r.id, rev: r.rev, at: r.at, ...(!mine.has(r.id as string) && { blob: r.blob }) })) as Change[],
      seq: (page.at(-1)?.seq as number) ?? Math.min(since, seq),
      more: sizes.length > page.length,
      bells: ((await storage.get<string[]>("bells")) ?? []).length,
      mail: ring ? (this.sql(`SELECT id, at, blob FROM mail WHERE blob != '' ORDER BY at LIMIT 50`) as unknown as Mail[]) : [],
      tested: (await storage.get<number>("tested")) ?? 0,
    } satisfies SyncReply);
  }

  private tell() {
    for (const ws of this.ctx.getWebSockets()) try { ws.send("new"); } catch { /* уже закрыт */ }
  }

  /** Подключить кольцо (key, link), сменить ссылку или отключить (link: null) */
  private async ring(b: Record<string, unknown>): Promise<Response> {
    this.sql(`CREATE TABLE IF NOT EXISTS mail (id TEXT PRIMARY KEY, at INTEGER NOT NULL, blob TEXT NOT NULL)`);
    const old = (await this.ctx.storage.get<RingSetup>("ring"))?.link;
    const off = b.link === null;
    if (!off && !(typeof b.link === "string" && TOKEN.test(b.link) && typeof b.key === "string" && /^[A-Za-z0-9+/]{87}=$/.test(b.key))) return reply(400);
    // Ключа больше нет ни у кого: неразобранное уже не прочитать
    if (off) this.sql(`DELETE FROM mail`);
    await this.ctx.storage.put({ ring: off ? null : ({ link: b.link as string, key: b.key as string, notify: b.notify !== false } satisfies RingSetup) });
    return reply(200, { old: old !== b.link ? old : undefined });
  }

  private async wakeAll() {
    await Promise.all(((await this.ctx.storage.get<string[]>("bells")) ?? []).map((t) => this.bell(t, "POST", undefined, "now").catch(() => {})));
  }

  /** Пришла запись. Открытый текст живёт только до конца этого вызова. */
  private async mail(b: Record<string, unknown>): Promise<Response> {
    const ring = await this.ctx.storage.get<RingSetup>("ring");
    if (!ring || ring.link !== b.link) return reply(404);
    const now = Date.now();
    if (b.test) {
      const before = (await this.ctx.storage.get<number>("tested")) ?? 0;
      await this.ctx.storage.put({ tested: now });
      this.tell();
      // Дела от проверки нет, но человек нажал кнопку и ждёт ответа: будим устройства, даже если о записях просили не сообщать
      if (now - before > 2000) await this.wakeAll();
      return reply(200, { ok: true, test: true });
    }
    const id = b.id as string;
    if (this.sql(`SELECT id FROM mail WHERE id = ?`, id).length) return reply(200, { ok: true, duplicate: true });
    this.sql(`DELETE FROM mail WHERE blob = '' AND at < ?`, now - 7 * 86_400_000);
    const { hour, waiting } = this.sql(`SELECT COALESCE(SUM(at > ${now - 3_600_000}), 0) AS hour, COALESCE(SUM(blob != ''), 0) AS waiting FROM mail`)[0] as { hour: number; waiting: number };
    if (hour >= LIMITS.mailHour || waiting >= LIMITS.mail) return reply(429);
    this.sql(`INSERT OR IGNORE INTO mail (id, at, blob) VALUES (?, ?, ?)`, id, now, await sealMail(ring.key, id, b.text as string));
    this.tell();
    if (ring.notify) await this.wakeAll();
    return reply(200, { ok: true, saved: 1 });
  }

  /** Общий список моментов: будим все устройства аккаунта, где включены уведомления */
  private async times(b: Record<string, unknown>): Promise<Response> {
    const { storage } = this.ctx;
    let bells = (await storage.get<string[]>("bells")) ?? [];
    if (typeof b.unlink === "string") {
      bells = bells.filter((t) => t !== b.unlink);
      await storage.put({ bells });
      return reply(200);
    }
    const times = b.times as number[];
    if (!Array.isArray(times) || times.length > LIMITS.times || !times.every(int)) return reply(400);
    const known = JSON.stringify((await storage.get<number[]>("times")) ?? []) === JSON.stringify(times);
    if (typeof b.link === "string" && TOKEN.test(b.link) && !bells.includes(b.link)) bells = [...bells, b.link].slice(-LIMITS.bells);
    else if (known) return reply(200);
    const alive = await Promise.all(bells.map((t) => this.bell(t, "PATCH", { times }).then((r) => r.status !== 404, () => true)));
    bells = bells.filter((_, i) => alive[i]);
    await storage.put({ times, bells });
    return reply(200, { linked: bells.includes(b.link as string) });
  }

  private bell = (token: string, method: string, body?: object, path = "") =>
    this.env.BELL.get(this.env.BELL.idFromName(token)).fetch(new Request(`https://bell/${path}`, { method, ...(body && { body: JSON.stringify(body) }) }));

  /** silence — выключить и напоминания: код сменили, и прежним устройствам больше ничего не должно приходить */
  private async remove(silence: boolean): Promise<Response> {
    const bells = (await this.ctx.storage.get<string[]>("bells")) ?? [];
    for (const ws of this.ctx.getWebSockets()) try { ws.send("new"); ws.close(1000, "gone"); } catch { /* уже закрыт */ }
    if (silence) await Promise.all(bells.map((t) => this.bell(t, "DELETE").catch(() => {})));
    await this.ctx.storage.deleteAll();
    return reply(200);
  }

  private live(): Response {
    if (this.ctx.getWebSockets().length >= LIMITS.sockets) return reply(429);
    const pair = new (globalThis as unknown as { WebSocketPair: new () => [Socket, Socket] }).WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0], headers: { "Sec-WebSocket-Protocol": "memoreto" } } as ResponseInit);
  }

  webSocketMessage(ws: Socket, msg: unknown) {
    if (msg === "ping") ws.send("pong");
  }
  webSocketClose(ws: Socket) {
    try { ws.close(1000); } catch { /* уже закрыт */ }
  }
}
