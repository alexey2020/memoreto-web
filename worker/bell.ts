/**
 * «Звонок» одного устройства. Хранит адрес доставки и список моментов, когда будить, — и больше ничего:
 * ни дел, ни имён, ни связи с другими устройствами. Имя объекта — случайный секрет этого устройства.
 */
import { allowedEndpoint, wake } from "./push";

export interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  put(entries: Record<string, unknown>): Promise<void>;
  setAlarm(at: number): Promise<void>;
  deleteAlarm(): Promise<void>;
  deleteAll(): Promise<void>;
}
export interface BellEnv { VAPID_KEY: string; DEV_PUSH?: string }

export const MAX_TIMES = 500;
const DAY = 86_400_000;
const AHEAD = 70 * DAY;
/** Устройство, которому не о чем напоминать и которое давно не приходило, забываем */
const FORGET = 90 * DAY;
const RETRY = [30_000, 60_000, 180_000, 600_000];

const reply = (status: number, body: object = {}) => Response.json(body, { status });

export class Bell {
  constructor(private ctx: { storage: Storage }, private env: BellEnv) {}

  private arm = (times: number[]) => this.ctx.storage.setAlarm(times.length ? times[0] : Date.now() + FORGET);

  private async forget() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async fetch(req: Request): Promise<Response> {
    const { storage } = this.ctx;
    if (req.method === "DELETE") {
      await this.forget();
      return reply(200);
    }
    const now = Date.now();
    if (req.method === "PUT" || req.method === "PATCH") {
      const b = (await req.json().catch(() => null)) as { endpoint?: unknown; times?: unknown } | null;
      // PATCH приходит из хранилища аккаунта (space.ts): моменты пересчитало другое устройство, адрес прежний
      if (b && req.method === "PATCH" && !(b.endpoint = await storage.get<string>("endpoint"))) return reply(404);
      if (!b || !allowedEndpoint(b.endpoint, this.env.DEV_PUSH) || !Array.isArray(b.times) || b.times.length > MAX_TIMES) return reply(400);
      if (!b.times.every((t) => Number.isInteger(t) && t < now + AHEAD)) return reply(400);
      // Сигнал, который вот-вот уйдёт, новым списком не теряем
      const unsent = ((await storage.get<number[]>("times")) ?? []).filter((t) => t <= now);
      const times = [...new Set([...unsent, ...(b.times as number[]).filter((t) => t > now)])].sort((x, y) => x - y);
      await storage.put({ endpoint: b.endpoint, times, tries: 0 });
      await this.arm(times);
      return reply(200, { times: times.length });
    }
    // POST — сигнал прямо сейчас: пробный или о записи с кольца (/now, приходит только из space.ts)
    const ring = new URL(req.url).pathname === "/now";
    const endpoint = await storage.get<string>("endpoint");
    if (!endpoint) return reply(404);
    if (!ring && now - ((await storage.get<number>("tested")) ?? 0) < 3000) return reply(429);
    if (!ring) await storage.put({ tested: now });
    const status = await wake(endpoint, this.env.VAPID_KEY).catch(() => 0);
    if (ring && (status < 200 || status >= 300)) {
      // Служба доставки отказала: попробуем ещё раз так же, как с обычным напоминанием
      const times = [now + 30_000, ...((await storage.get<number[]>("times")) ?? [])].sort((x, y) => x - y);
      await storage.put({ times });
      await this.arm(times);
    }
    return reply(status >= 200 && status < 300 ? 200 : 502, { status });
  }

  async alarm(): Promise<void> {
    const { storage } = this.ctx;
    const endpoint = await storage.get<string>("endpoint");
    const times = (await storage.get<number[]>("times")) ?? [];
    if (!endpoint || !times.length) return this.forget();
    const now = Date.now();
    const rest = times.filter((t) => t > now);
    if (rest.length === times.length) return this.arm(times);

    const status = await wake(endpoint, this.env.VAPID_KEY).catch(() => 0);
    const tries = (await storage.get<number>("tries")) ?? 0;
    if ((status < 200 || status >= 300) && tries < RETRY.length) {
      await storage.put({ tries: tries + 1 });
      return storage.setAlarm(now + RETRY[tries]);
    }
    // Подписки больше нет: приложение удалили или уведомления запретили. С первого раза не верим:
    // сразу после подписки служба Google отвечает 410 и на живой адрес
    if (status === 404 || status === 410) return this.forget();
    await storage.put({ times: rest, tries: 0 });
    await this.arm(rest);
  }
}
