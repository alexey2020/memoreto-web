/**
 * Сколько устройств открывали Memoreto за день, неделю и месяц. Хранятся только суммы.
 * Устройство само помнит, когда заходило в прошлый раз, и говорит «на этой неделе я впервые»,
 * поэтому номер ему не нужен и связать два захода нельзя. Сутки — по UTC.
 */
export interface Counts { day: number; prevDay: number; week: number; prevWeek: number; month: number; prevMonth: number }
/** Функции веб-версии: другое слово сервер не запишет (src/core/usage.ts) */
export const FEATURES = ["backlog", "week", "repeat", "nag", "estimate", "many", "shop", "cats", "praise", "neuro", "parse", "bell", "sync", "ring", "import"];
export interface FeatureCounts { id: string; week: number; month: number; prevMonth: number }
interface Storage { get<T>(key: string): Promise<T | undefined>; put(entries: Record<string, unknown>): Promise<void> }

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const monday = (ms: number) => iso(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY);

/** Суммы по дням для графика, от давних к сегодняшнему: сколько устройств заходило и сколько было нейропохвал */
export interface History { days: { day: string; devices: number; praises: number }[]; features: FeatureCounts[] }
export const HISTORY_DAYS = 30;

/** Ключи текущих дня, недели и месяца */
export const periods = (now: number) => ({ day: `d ${iso(now)}`, week: `w ${monday(now)}`, month: `m ${iso(now).slice(0, 7)}` });

export class Visits {
  constructor(private ctx: { storage: Storage }) {}

  async fetch(req: Request): Promise<Response> {
    const { storage } = this.ctx;
    const n = async (key: string) => (await storage.get<number>(key)) ?? 0;
    const now = Date.now();
    const p = periods(now);
    const { pathname } = new URL(req.url);
    // Эти два адреса зовут только сам сервер и админка: из интернета сюда попадают /api/visit и /api/used
    if (pathname === "/praise") {
      const key = `p ${iso(now)}`;
      await storage.put({ [key]: (await n(key)) + 1 });
      return new Response(null, { status: 204 });
    }
    if (pathname === "/history") {
      const days = Array.from({ length: HISTORY_DAYS }, (_, i) => iso(now - (HISTORY_DAYS - 1 - i) * DAY));
      const d = new Date(now);
      const before = periods(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).month;
      const features = await Promise.all(FEATURES.map(async (id) => ({ id, week: await n(`f ${id} ${p.week}`), month: await n(`f ${id} ${p.month}`), prevMonth: await n(`f ${id} ${before}`) })));
      return Response.json({ features, days: await Promise.all(days.map(async (day) => ({ day, devices: await n(`d ${day}`), praises: await n(`p ${day}`) }))) } satisfies History);
    }
    if (req.method === "POST") {
      const b = (await req.json().catch(() => null)) as { f?: unknown; week?: unknown; month?: unknown } | null;
      const feature = pathname === "/api/used";
      if (!b || (feature && !FEATURES.includes(b.f as string))) return new Response(null, { status: 400 });
      const keys = feature ? [...(b.week === true ? [`f ${b.f} ${p.week}`] : []), ...(b.month === true ? [`f ${b.f} ${p.month}`] : [])] : [p.day, ...(b.week === true ? [p.week] : []), ...(b.month === true ? [p.month] : [])];
      const next: Record<string, number> = {};
      for (const k of keys) next[k] = (await n(k)) + 1;
      await storage.put(next);
      return new Response(null, { status: 204 });
    }
    const d = new Date(now);
    const counts: Counts = {
      day: await n(p.day), prevDay: await n(periods(now - DAY).day),
      week: await n(p.week), prevWeek: await n(periods(now - 7 * DAY).week),
      month: await n(p.month), prevMonth: await n(periods(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)).month),
    };
    return Response.json(counts);
  }
}
