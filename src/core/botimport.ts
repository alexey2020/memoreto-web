/**
 * Разовый перенос дел из Telegram-бота. Бот отдаёт копию по одноразовому коду прямо этой странице, шифруем здесь.
 * Когда бот остановится — удалить вместе с src/BotImport.tsx и worker/src/web.ts в reminder-bot.
 */
import { localDay, localToUtc, parseDate, type Rule } from "./schedule";
import { accessCode, getSnapshot, hasRecord, write } from "./store";
import { RING_CAT, type Data } from "./types";

const BOT = location.hostname === "localhost" ? "http://localhost:8789" : "https://memoreto.me";

/** Что присылает бот: см. WebExport в reminder-bot/worker/src/web.ts */
export interface FromBot {
  tasks: { id: number; title: string; note?: string; rule: Rule; cat?: number; est: number | null; created: number; nag?: boolean; marks?: { slot: string; at: number }[]; snoozes?: { slot: string; until: number }[] }[];
  cats: { id: number; name: string; color: string; ring?: boolean }[];
  shop: { id: number; title: string; created: number }[];
  paused: string[];
  nag: number;
}
export interface Plan { changes: [string, Data][]; tasks: number; cats: number; shop: number; skipped: number; paused: string[]; nag: number;
  /** Несделанные разовые дела, день которых прошёл: их видно только в том дне */
  late: { title: string; day: number }[] }

export class ImportError extends Error {}

export async function fetchFromBot(code: string): Promise<FromBot> {
  let res: Response;
  try {
    // Тело — простой текст: так браузер не шлёт лишний предварительный запрос
    res = await fetch(`${BOT}/bot/web`, { method: "POST", body: code.replace(/[^0-9A-Z]/g, ""), credentials: "omit" });
  } catch {
    throw new ImportError("Нет связи с ботом. Проверьте интернет и попробуйте ещё раз.");
  }
  if (res.status === 404) throw new ImportError("Код не подошёл: он одноразовый и действует 10 минут. Получите новый командой /web.");
  if (!res.ok) throw new ImportError("Бот не смог отдать дела. Получите новый код командой /web и попробуйте ещё раз.");
  return (await res.json()) as FromBot;
}

const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, "е");
const ruleKey = (r: Rule) => JSON.stringify(Object.entries(r).sort(([a], [b]) => a.localeCompare(b)));

/**
 * Номер записи — из номера в боте и кода доступа: повторный перенос попадает в те же записи, поэтому не создаёт
 * повторов и не возвращает удалённое, а сервер по номеру не узнает, какое это дело в боте.
 */
async function idOf(kind: string, id: number): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${accessCode()}|bot|${kind}|${id}`)));
  return [...h.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Что изменится, если перенести. Ничего не записывает. */
export async function planImport(x: FromBot): Promise<Plan> {
  const s = getSnapshot();
  const changes: [string, Data][] = [];
  const plan: Plan = { changes, tasks: 0, cats: 0, shop: 0, skipped: 0, paused: x.paused, late: [], nag: x.nag - x.tasks.filter((t) => t.nag).length };
  const cats = new Map<number, string>();
  const now = Date.now();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = localDay(now, tz);
  for (const [i, c] of x.cats.entries()) {
    const same = s.cats.find((o) => (c.ring ? o.id === RING_CAT : norm(o.name) === norm(c.name)));
    const id = same?.id ?? (c.ring ? RING_CAT : await idOf("cat", c.id));
    // Категорию здесь удалили: дела переносим без неё. Категория кольца заводится заново, как и при новой записи
    if (!same && !c.ring && hasRecord(id)) continue;
    cats.set(c.id, id);
    if (same) continue;
    changes.push([id, { k: "cat", name: c.name, color: c.color, created: c.ring ? 0 : now + i / 1000 }]);
    plan.cats++;
  }
  const have = new Set(s.tasks.map((t) => `${norm(t.title)}|${ruleKey(t.rule)}`));
  for (const t of x.tasks) {
    const id = await idOf("task", t.id);
    if (hasRecord(id) || have.has(`${norm(t.title)}|${ruleKey(t.rule)}`)) { plan.skipped++; continue; }
    const cat = t.cat === undefined ? undefined : cats.get(t.cat);
    changes.push([id, { k: "task", title: t.title, rule: t.rule, est: t.est,
      // Повторяющееся ведём с начала дня: несделанное сегодня утром должно остаться в списке
      created: t.rule.type === "once" ? t.created : Math.min(t.created, localToUtc(localDay(t.created, tz), 0, tz)), ...(t.note && { note: t.note }), ...(cat && { cat }), ...(t.nag && { nag: true }) }]);
    for (const [i, m] of (t.marks ?? []).entries()) changes.push([await idOf(`mark${i}`, t.id), { k: "mark", task: id, slot: m.slot, at: m.at }]);
    for (const [i, z] of (t.snoozes ?? []).entries()) changes.push([await idOf(`snooze${i}`, t.id), { k: "snooze", task: id, slot: z.slot, until: z.until }]);
    plan.tasks++;
    const day = t.rule.type === "once" && !t.rule.week && !t.rule.backlog && !t.rule.carry && !t.marks?.length ? parseDate(t.rule.date) : null;
    if (day !== null && day < today) plan.late.push({ title: t.title, day });
  }
  plan.late.sort((a, b) => b.day - a.day);
  const shop = new Set(s.shop.filter((i) => !i.bought).map((i) => norm(i.title)));
  for (const i of x.shop) {
    const id = await idOf("shop", i.id);
    if (hasRecord(id) || shop.has(norm(i.title))) { plan.skipped++; continue; }
    changes.push([id, { k: "shop", title: i.title, bought: false, created: i.created }]);
    plan.shop++;
  }
  return plan;
}

export const applyImport = (plan: Plan) => write(plan.changes);
