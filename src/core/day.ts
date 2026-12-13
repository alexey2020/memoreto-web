/**
 * Что показать в списке дня. Время дел — местное, «на часах»: дело в 9:00 остаётся в 9:00 в любом поясе.
 * Правила те же, что у бота: см. dayPlan и carryDay в reminder-bot.
 */
import { fmtDay, fmtMinutes, localDay, localMinutes, matchesDay, parseDate, slotMinutes, weekStart } from "./schedule";
import type { Mark, Task, WithId } from "./types";

/** Отметка разового дела: срабатывание у него одно */
export const ONCE = "1";
export interface Line {
  task: WithId<Task>;
  slot: string;
  min: number | null;
  done: boolean;
  /** Ждёт отметки с этого дня (для дел на неделю — с этого понедельника) */
  since?: number;
}
export interface DayView { allDay: Line[]; timed: Line[]; week: Line[]; done: Line[] }
export type Marks = Map<string, Map<string, WithId<Mark>>>;

/** На сколько дней назад искать неотмеченное повторяющееся дело «до отметки» */
const LOOK_BACK = 400;
const slotKey = (day: number, min: number | null) => (min === null ? fmtDay(day) : `${fmtDay(day)} ${fmtMinutes(min)}`);
const slotsOf = (t: Task): (number | null)[] => (t.rule.allDay ? [null] : slotMinutes(t.rule));

export const isOpen = (t: WithId<Task>, marks: Marks) => t.rule.type !== "once" || !marks.get(t.id)?.has(ONCE);

/** Ближайшее срабатывание дела, на каком бы дне оно ни стояло: для карточки только что добавленного */
export function nextLine(task: WithId<Task>, marks: Marks, today: number, now: number): Line {
  const line = (slot: string, min: number | null): Line => ({ task, slot, min, done: !!marks.get(task.id)?.has(slot) });
  const r = task.rule;
  const all = r.week || r.backlog ? [null] : slotsOf(task);
  if (r.type === "once") return line(ONCE, all[0] ?? null);
  for (let d = today; d < today + 800; d++) {
    if (!matchesDay(r, d)) continue;
    const min = all.find((m) => m === null || d > today || m > now);
    if (min !== undefined) return line(slotKey(d, min), min);
  }
  return line(slotKey(today, all[0] ?? null), all[0] ?? null);
}

export function buildDay(tasks: WithId<Task>[], marks: Marks, day: number, today: number, tz: string): DayView {
  const v: DayView = { allDay: [], timed: [], week: [], done: [] };
  const add = (l: Line) => (l.done ? v.done : l.min === null ? v.allDay : v.timed).push(l);
  for (const task of tasks) {
    const r = task.rule;
    const own = marks.get(task.id);
    const doneDay = (m: Mark) => localDay(m.at, tz);

    if (r.type === "once") {
      const mark = own?.get(ONCE);
      const date = parseDate(r.date);
      const min = slotsOf(task)[0] ?? null;
      if (r.backlog || r.week) {
        if (mark) doneDay(mark) === day && v.done.push({ task, slot: ONCE, min: null, done: true });
        else if (r.week && date! <= weekStart(day) && weekStart(day) >= weekStart(today)) {
          v.week.push({ task, slot: ONCE, min: null, done: false, since: date! < weekStart(day) ? date! : undefined });
        }
        continue;
      }
      const shown = !r.carry ? date! : mark ? doneDay(mark) : Math.max(date!, today);
      if (shown !== day) continue;
      const late = !mark && date! < day;
      // Просроченное «до отметки» теряет время и ждёт вверху, среди дел на весь день
      add({ task, slot: ONCE, min: late ? null : min, done: !!mark, since: late ? date! : undefined });
      continue;
    }

    const born = localDay(task.created, tz);
    /** Это время прошло ещё до того, как дело добавили */
    const before = (d: number, min: number | null) => min !== null && d === born && min < localMinutes(task.created, tz);
    if (day >= born && matchesDay(r, day)) {
      for (const min of slotsOf(task)) {
        const slot = slotKey(day, min);
        const mark = own?.get(slot);
        if (mark && r.carry && doneDay(mark) !== day) continue;
        if (!mark && ((r.carry && day < today) || before(day, min))) continue;
        add({ task, slot, min, done: !!mark });
      }
    }
    if (!r.carry) continue;
    // Отмеченное сегодня, хотя ждало с другого дня
    for (const [slot, mark] of own ?? []) {
      if (doneDay(mark) === day && slot.slice(0, 10) !== fmtDay(day)) v.done.push({ task, slot, min: null, done: true });
    }
    if (day !== today || matchesDay(r, today)) continue;
    for (let d = today - 1; d >= Math.max(born, today - LOOK_BACK); d--) {
      if (!matchesDay(r, d)) continue;
      const last = slotsOf(task).at(-1) ?? null;
      const slot = slotKey(d, last);
      if (!own?.has(slot) && !before(d, last)) v.allDay.push({ task, slot, min: null, done: false, since: d });
      break;
    }
  }
  const byTime = (a: Line, b: Line) => (a.min ?? -1) - (b.min ?? -1);
  v.timed.sort(byTime);
  v.done.sort(byTime);
  return v;
}
