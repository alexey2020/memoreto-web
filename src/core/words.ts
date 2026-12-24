/** Даты и расписания словами, на выбранном языке. */
import { t } from "./lang";
import { dayParts, parseDate, type Rule } from "./schedule";

export const dateText = (n: number, withYear = false) => {
  const p = dayParts(n);
  return t.date.day(p.d, p.m, withYear ? p.y : undefined);
};

/** «7–13 декабря», «28 декабря – 3 января» */
export function weekRange(monday: number): string {
  const a = dayParts(monday);
  const b = dayParts(monday + 6);
  return a.m === b.m ? t.date.range(a.d, b.d, b.m) : `${dateText(monday)} – ${dateText(monday + 6)}`;
}

/** Коротко, для кнопок: «20 дек», неделя — «14–20 дек» или «28 дек–3 янв» */
export function shortDate(day: number, to = day): string {
  const a = dayParts(day);
  const b = dayParts(to);
  const end = t.date.short(b.d, b.m);
  return day === to ? end : a.m === b.m ? `${a.d}–${end}` : `${t.date.short(a.d, a.m)}–${end}`;
}

/** «Ежедневно в 09:00 и 21:00», «По пн, ср и пт в 10:00» и т. п. */
export function describeRule(rule: Rule): string {
  const r = t.rule;
  if (rule.backlog) return r.backlog;
  if (rule.week) return r.week(weekRange(parseDate(rule.date)!));
  const days = rule.days ?? [];
  const what =
    rule.type === "once" ? dateText(parseDate(rule.date)!, true)
    : rule.type === "monthly" ? r.monthly(days)
    : rule.type === "yearly" ? r.yearly(dateText(parseDate(rule.date)!))
    : rule.type === "daily" ? ((rule.every ?? 1) === 1 ? r.daily : r.everyDays(rule.every!))
    : days.length === 7 ? r.daily
    : days.join() === "1,2,3,4,5" ? r.weekdays
    : days.join() === "6,7" ? r.weekends
    : r.weekly(days);
  const i = rule.interval;
  const when = rule.allDay ? r.allDay : i ? r.interval(i.every, i.from, i.to) : r.times(rule.times ?? []);
  const end = rule.type !== "once" && rule.end ? r.until(dateText(parseDate(rule.end)!, true)) : "";
  return what + when + end + (rule.carry ? r.carry : "");
}

/** «12 дел, 3 категории» — по частям */
export const tasksCats = (tasks: number, cats: number) => [t.counts.tasks(tasks), t.counts.cats(cats)];
