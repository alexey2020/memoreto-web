/**
 * Что показать в списке дня. Время дел — местное, «на часах»: дело в 9:00 остаётся в 9:00 в любом поясе.
 * Правила те же, что у бота: см. dayPlan и carryDay в reminder-bot.
 */
import { fmtDay, fmtMinutes, localDay, localMinutes, matchesDay, parseDate, slotMinutes, weekStart, type Rule } from "./schedule";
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
/** events — сначала без времени, потом по часам */
export interface DayView { events: Line[]; allDay: Line[]; timed: Line[]; week: Line[]; done: Line[] }
export type Marks = Map<string, Map<string, WithId<Mark>>>;

/** На сколько дней назад искать неотмеченное повторяющееся дело «до отметки» */
const LOOK_BACK = 400;
/** Для ежегодного — два прошлых раза */
const LOOK_BACK_YEARLY = 800;
/** Неотмеченные разы такого дела копятся: каждый месяц или год ждёт отметки сам по себе */
export const stacks = (r: Rule) => !!r.carry && (r.type === "monthly" || r.type === "yearly");
export const slotKey = (day: number, min: number | null) => (min === null ? fmtDay(day) : `${fmtDay(day)} ${fmtMinutes(min)}`);
export const slotsOf = (t: Task): (number | null)[] => (t.rule.allDay ? [null] : slotMinutes(t.rule));

/** Событию нужен день: с другого устройства могло прийти «на неделю» или «потом» — тогда это снова дело */
export const isEvent = (t: Pick<Task, "event" | "rule">) => !!t.event && !t.rule.week && !t.rule.backlog;
/** Конец события, если его можно показать: у дела его нет, а при нескольких временах непонятно, к какому он */
export const endOf = (t: Pick<Task, "event" | "rule" | "end">) => (t.end && isEvent(t) && t.rule.times?.length === 1 ? t.end : undefined);
/** «10:00» или «10:00–19:00» */
export const span = (t: Pick<Task, "event" | "rule" | "end">, min: number) => { const end = endOf(t); return end ? `${fmtMinutes(min)}–${end}` : fmtMinutes(min); };

/**
 * Дело в работе: когда начали и до скольких хватит оценки. Без оценки — просто в работе.
 * На следующий день снова не начато, если только его время ещё идёт. «Жду» делают другие — начинать нечего.
 */
export function working(t: Pick<Task, "started" | "event" | "rule" | "est">, slot: string, now: number, tz: string): { at: number; until?: number } | undefined {
  const at = t.started?.[slot];
  if (!at || isEvent(t) || t.est === 0) return undefined;
  const until = t.est ? at + t.est * 60_000 : undefined;
  return localDay(at, tz) === localDay(now, tz) || (until ?? 0) > now ? { at, until } : undefined;
}

/** Во сколько перенесённый раз: в своё время, а если его у дела сменили — в новое */
export function movedMin(task: Task, slot: string): number | null {
  const all = slotsOf(task);
  return all.find((m) => m !== null && fmtMinutes(m) === slot.slice(11)) ?? (all.length === 1 ? all[0] : null);
}
/** Неотмеченный раз, который перенесли на этот день */
export const movedOn = (task: WithId<Task>, marks: Marks, day: number) =>
  Object.keys(task.moved ?? {}).find((slot) => parseDate(task.moved![slot]) === day && !marks.get(task.id)?.has(slot));

export const isOpen = (t: WithId<Task>, marks: Marks) => t.rule.type !== "once" || !marks.get(t.id)?.has(ONCE);

/** Ближайшее срабатывание дела, на каком бы дне оно ни стояло: для карточки только что добавленного */
export function nextLine(task: WithId<Task>, marks: Marks, today: number, now: number): Line {
  const line = (slot: string, min: number | null): Line => ({ task, slot, min, done: !isEvent(task) && !!marks.get(task.id)?.has(slot) });
  const r = task.rule;
  const all = r.week || r.backlog ? [null] : slotsOf(task);
  if (r.type === "once") return line(ONCE, all[0] ?? null);
  for (let d = today; d < today + 800; d++) {
    const moved = movedOn(task, marks, d);
    if (moved) return { ...line(moved, movedMin(task, moved)), since: parseDate(moved.slice(0, 10)) ?? undefined };
    if (!matchesDay(r, d)) continue;
    const min = all.find((m) => (m === null || d > today || m > now) && !task.moved?.[slotKey(d, m)] && !marks.get(task.id)?.get(slotKey(d, m))?.off);
    if (min !== undefined) return line(slotKey(d, min), min);
  }
  return line(slotKey(today, all[0] ?? null), all[0] ?? null);
}

/** Напоминания считают одни и те же прошлые дни на два месяца вперёд — помним ответ, пока правило то же */
const known = new WeakMap<Rule, Map<number, boolean>>();
function matches(rule: Rule, day: number): boolean {
  let days = known.get(rule);
  if (!days) known.set(rule, (days = new Map()));
  let is = days.get(day);
  if (is === undefined) days.set(day, (is = matchesDay(rule, day)));
  return is;
}

/**
 * Неотмеченные прошлые разы ежемесячного или ежегодного дела «до отметки», от давних к недавним: каждый ждёт сам по себе,
 * иначе неполученная оплата пропала бы с приходом следующей. Отметок в месяце столько, сколько было разов, —
 * месяц закрыт, даже если потом у дела сменили число или время.
 */
function unpaid(task: WithId<Task>, marks: Iterable<string>, today: number, from: number): number[] {
  const slots = slotsOf(task);
  // Сегодняшний раз и отмеченные заранее прошлых не закрывают
  const own = [...marks].filter((x) => { const d = parseDate(x.slice(0, 10)); return d === null || d < today || !matches(task.rule, d); });
  const days: number[] = [];
  for (let d = from; d < today; d++) if (matches(task.rule, d)) days.push(d);
  return days.filter((d) => {
    const month = fmtDay(d).slice(0, 7);
    const same = days.filter((x) => fmtDay(x).startsWith(month));
    return own.filter((x) => x.startsWith(month)).length < same.length * slots.length && !own.includes(slotKey(d, slots.at(-1) ?? null));
  });
}

/**
 * Событие стоит на всех подходящих днях, и до того, как его записали: день рождения был и в прошлом году.
 * Дата ежегодного и начало «раз в N дней» ставятся сами, от дня записи, — отсчёт продолжаем назад. Сказанное «с 1 марта» остаётся.
 */
function eventOn(r: Rule, day: number): boolean {
  const start = parseDate(r.start);
  if (r.type === "yearly") return matchesDay({ ...r, date: `2000${r.date!.slice(4)}`, start: undefined }, day);
  if (r.type === "daily" && (r.every ?? 1) > 1 && start !== null && day < start) return (start - day) % r.every! === 0 && matchesDay({ ...r, every: 1, start: undefined }, day);
  return matchesDay(r, day);
}

export function buildDay(tasks: WithId<Task>[], marks: Marks, day: number, today: number, tz: string): DayView {
  const v: DayView = { events: [], allDay: [], timed: [], week: [], done: [] };
  const add = (l: Line) => (l.done ? v.done : l.min === null ? v.allDay : v.timed).push(l);
  for (const task of tasks) {
    const r = task.rule;
    const own = marks.get(task.id);
    if (isEvent(task)) {
      const once = r.type === "once";
      if (eventOn(r, day)) for (const min of slotsOf(task)) {
        const slot = once ? ONCE : slotKey(day, min);
        if (!own?.get(slot)?.off) v.events.push({ task, slot, min, done: false });
      }
      continue;
    }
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

    /** Перенесённые разы стоят там, куда их перенесли, — не на своём дне */
    const moved = task.moved ?? {};
    for (const [slot, to] of Object.entries(moved)) {
      const at = parseDate(to);
      const mark = own?.get(slot);
      if (at === null || mark?.off) continue;
      if (mark) {
        if (doneDay(mark) === day) v.done.push({ task, slot, min: null, done: true });
        continue;
      }
      // «До отметки» ждёт с этого дня каждый день; без этого — только в тот день
      const shown = r.carry ? (day === today ? at <= today : day === at && at > today) : day === at;
      // В день, на который перенесли, — в своё время; дальше ждёт, как просроченное, без времени
      if (shown) add({ task, slot, min: day === at ? movedMin(task, slot) : null, done: false, since: parseDate(slot.slice(0, 10)) ?? undefined });
    }

    const born = localDay(task.created, tz);
    /** Это время прошло ещё до того, как дело добавили */
    const before = (d: number, min: number | null) => min !== null && d === born && min < localMinutes(task.created, tz);
    const stacked = stacks(r);
    if (stacked && day === today) {
      const last = slotsOf(task).at(-1) ?? null;
      for (const d of unpaid(task, own?.keys() ?? [], today, Math.max(born, task.since ?? 0, today - (r.type === "yearly" ? LOOK_BACK_YEARLY : LOOK_BACK)))) {
        if (!before(d, last) && !moved[slotKey(d, last)]) v.allDay.push({ task, slot: slotKey(d, last), min: null, done: false, since: d });
      }
    }
    if (day >= born && matchesDay(r, day)) {
      for (const min of slotsOf(task)) {
        const slot = slotKey(day, min);
        const mark = own?.get(slot);
        if (mark?.off || moved[slot]) continue;
        if (mark && r.carry && doneDay(mark) !== day) continue;
        if (!mark && ((r.carry && day < today) || before(day, min))) continue;
        add({ task, slot, min, done: !!mark });
      }
    }
    if (!r.carry) continue;
    // Отмеченное сегодня, хотя ждало с другого дня
    for (const [slot, mark] of own ?? []) {
      if (!mark.off && !moved[slot] && doneDay(mark) === day && slot.slice(0, 10) !== fmtDay(day)) v.done.push({ task, slot, min: null, done: true });
    }
    if (stacked || day !== today || matchesDay(r, today)) continue;
    for (let d = today - 1; d >= Math.max(born, today - LOOK_BACK); d--) {
      if (!matchesDay(r, d)) continue;
      const last = slotsOf(task).at(-1) ?? null;
      const slot = slotKey(d, last);
      if (!own?.has(slot) && !moved[slot] && !before(d, last)) v.allDay.push({ task, slot, min: null, done: false, since: d });
      break;
    }
  }
  const byTime = (a: Line, b: Line) => (a.min ?? -1) - (b.min ?? -1);
  v.events.sort(byTime);
  v.timed.sort(byTime);
  v.done.sort(byTime);
  return v;
}

/** Каждый день одно и то же: в обзоре такие дела заслонили бы остальные */
const everyDay = (r: Rule) => (r.type === "daily" && (r.every ?? 1) === 1) || (r.type === "weekly" && r.days?.length === 7);

/**
 * Значки у названия: дело ещё повторится; неотмеченное само перейдёт на следующий день; останется в своём дне.
 * Разовые переходят почти все, поэтому у них помечено исключение; в прошедшем дне остались только такие, и помечать нечего.
 * Повторы, наоборот, обычно не переходят. Ежедневному и незачем: завтра будет свой раз.
 */
export const signs = (r: Rule, done: boolean, today: number) => ({
  again: r.type !== "once",
  onward: !!r.carry && !done && r.type !== "once" && !everyDay(r),
  stays: !r.carry && !done && r.type === "once" && !r.week && !r.backlog && parseDate(r.date)! >= today,
});

export interface Planned { day: number; lines: { line: Line; more: number }[] }
/** Запланированное по дням, без пустых дней, ежедневных дел и дел без точной даты. more — сколько ещё раз дело в этот день. */
export function planned(tasks: WithId<Task>[], marks: Marks, from: number, to: number, today: number, tz: string): Planned[] {
  const dated = tasks.filter((x) => !x.rule.week && !x.rule.backlog && !everyDay(x.rule));
  const out: Planned[] = [];
  for (let day = from; day <= to; day++) {
    const v = buildDay(dated, marks, day, today, tz);
    const lines: Planned["lines"] = [];
    // Порядок тот же, что в списке дня
    for (const line of [...v.events, ...v.timed, ...v.allDay]) {
      const same = lines.find((x) => x.line.task.id === line.task.id && x.line.min !== null && line.min !== null);
      if (same) same.more++;
      else lines.push({ line, more: 0 });
    }
    if (lines.length) out.push({ day, lines });
  }
  return out;
}
