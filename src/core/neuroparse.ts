/** Нейроразбор на устройстве: спросить Claude и проверить ответ. Ничего, кроме фразы и сегодняшней даты, не уходит. */
import { ESTIMATES } from "./estimate";
import { lang } from "./lang";
import type { Parsed } from "./parse";
import { dayParts, fmtDay, fmtMinutes, normalizeRule, parseDate, slotMinutes, type Rule } from "./schedule";
import type { Now } from "./phrase/cut";
import { used } from "./usage";

/** Дело из ответа: поля приходят с сервера, поэтому верить им нельзя */
type Raw = Partial<Record<"title" | "type" | "date" | "every" | "days" | "times" | "from" | "to" | "step" | "end" | "until_done" | "nag" | "minutes", unknown>>;

function toRule(r: Raw, now: Now): Rule | null {
  const day = typeof r.date === "string" ? r.date : undefined;
  if (r.type === "none") return null;
  if (r.type === "backlog") return { type: "once", backlog: true };
  if (r.type === "week") return normalizeRule({ type: "once", date: day ?? fmtDay(now.day), week: true });
  const times = Array.isArray(r.times) ? (r.times as string[]) : [];
  const interval = r.from && r.to && r.step && !times.length ? { from: r.from, to: r.to, every: r.step } : undefined;
  // День недели или число не назвал отдельно — берём из даты начала
  const first = parseDate(day);
  const named = Array.isArray(r.days) ? r.days : [];
  const days = named.length || first === null ? named : [r.type === "weekly" ? dayParts(first).wd : dayParts(first).d];
  const rule = normalizeRule({
    type: r.type, ...(interval ? { interval } : times.length ? { times } : { allDay: true }), carry: r.until_done === true,
    date: day, every: r.every ?? 1, days, start: day ?? (r.type === "daily" && Number(r.every) > 1 ? fmtDay(now.day) : undefined), end: r.end ?? undefined,
  });
  // Прошедший день — ошибка разбора: пусть человек выберет сам
  if (rule.type === "once" && (parseDate(rule.date)! < now.day || (parseDate(rule.date) === now.day && rule.times && Math.max(...slotMinutes(rule)) <= now.min))) return null;
  return rule;
}

export function toParsed(items: unknown, now: Now): Parsed[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((x: Raw | null) => {
    const title = typeof x?.title === "string" ? x.title.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    if (!x || !title) return [];
    let rule: Rule | null = null;
    try { rule = toRule(x, now); } catch { /* расписание не сходится — спросим «когда?» */ }
    const min = Number(x.minutes);
    const est = min > 0 ? ESTIMATES.filter(Boolean).reduce((a, b) => (Math.abs(b - min) < Math.abs(a - min) ? b : a)) : undefined;
    return [{ title, rule, ...(est && { est }), ...(x.nag === true && (rule?.times || rule?.interval) && { nag: true }) }];
  });
}

export const MAX_TEXT = 2000;
export type Failure = "fail" | "limit" | "long" | "empty";

export async function askParse(text: string, now: Now, tz: string): Promise<Parsed[] | Failure> {
  if (text.trim().length > MAX_TEXT) return "long";
  try {
    const res = await fetch("/api/parse", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(25_000),
      body: JSON.stringify({ text, lang, now: `${fmtDay(now.day)} ${fmtMinutes(now.min)}`, tz }),
    });
    if (res.status === 429) return "limit";
    if (!res.ok) return "fail";
    const list = toParsed(((await res.json()) as { items?: unknown }).items, now);
    if (!list.length) return "empty";
    used("parse");
    return list;
  } catch {
    return "fail";
  }
}
