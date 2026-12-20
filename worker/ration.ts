interface Storage {
  get<T>(key: string): Promise<T | undefined>;
  put(entries: Record<string, unknown>): Promise<void>;
  setAlarm(at: number): Promise<void>;
  deleteAll(): Promise<void>;
}
interface Day { day: number; salt: string; total: number; used: Record<string, number> }
const DAY = 86_400_000;

/** IPv6-адресов у одного человека много, общее у них — начало */
export const home = (ip: string) => {
  if (!ip.includes(":")) return ip;
  const [left, right] = ip.split("::");
  const a = left ? left.split(":") : [];
  const b = right ? right.split(":") : [];
  return (right === undefined ? a : [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b]).slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":");
};

/**
 * Счётчик отзывов за сутки (UTC), чтобы никто не завалил ими автора: person — с одного адреса, day — на всех. Вместо адреса — его отпечаток
 * с солью, которая живёт один день. В полночь всё стирается.
 */
export class Ration {
  constructor(private ctx: { storage: Storage }) {}

  async fetch(req: Request): Promise<Response> {
    const { storage } = this.ctx;
    const ip = home(await req.text());
    const limit = new URL(req.url).searchParams;
    const now = Date.now();
    const today = Math.floor(now / DAY);
    const old = await storage.get<Day>("day");
    const d: Day = old?.day === today ? old : { day: today, salt: crypto.randomUUID(), total: 0, used: {} };
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${d.salt} ${ip}`)));
    const who = [...hash.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
    const n = Object.hasOwn(d.used, who) ? d.used[who] : 0;
    if (n >= Number(limit.get("person")) || d.total >= Number(limit.get("day"))) return new Response(null, { status: 429 });
    await storage.put({ day: { ...d, total: d.total + 1, used: { ...d.used, [who]: n + 1 } } });
    if (old?.day !== today) await storage.setAlarm((today + 1) * DAY);
    return new Response(null, { status: 204 });
  }

  alarm = () => this.ctx.storage.deleteAll();
}
