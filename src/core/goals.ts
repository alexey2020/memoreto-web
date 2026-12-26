/**
 * Цели: на год советуем не больше десяти, в фокусе — до трёх. Шаги к цели — обычные дела, у которых записан её номер.
 * «Фокус» помнит квартал: начался новый — экран один раз спросит, те же ли цели важны.
 */
import { buildDay, isEvent, movedMin, movedOn, ONCE, slotKey, slotsOf, type Line, type Marks } from "./day";
import { dayParts, localDay, matchesDay, parseDate, weekStart } from "./schedule";
import type { Goal, Task, WithId } from "./types";

/** Совет, а не запрет */
export const PER_YEAR = 10;
export const IN_FOCUS = 3;

export const quarterOf = (day: number) => { const { y, m } = dayParts(day); return y * 4 + Math.floor((m - 1) / 3); };
/** Квартал, на который выбирают цели года: нынешний, а у будущего года — первый */
export const focusQuarter = (year: number, today: number) => Math.max(year * 4, quarterOf(today));
export const quarterEnd = (quarter: number) => {
  const [y, m] = [Math.floor((quarter + 1) / 4), ((quarter + 1) % 4) * 3 + 1];
  return parseDate(`${y}-${String(m).padStart(2, "0")}-01`)! - 1;
};

/** Какой год открыть: в декабре, когда на этот год целей не осталось, — уже следующий */
export function firstYear(goals: Goal[], today: number): number {
  const { y, m } = dayParts(today);
  return m === 12 && !goals.some((g) => g.year === y && !g.done) ? y + 1 : y;
}

/** Шаг впереди. day — когда его делать; null — в бэклоге, без срока */
export interface Step { line: Line; day: number | null }
export interface Progress {
  next: Step[];
  /** Сколько раз отмечены дела этой цели и когда последний */
  done: number;
  last: number | null;
  /** На эту неделю ничего не сделано и впереди ничего не запланировано */
  idle: boolean;
}

/** Ближайшее неотмеченное срабатывание после сегодняшнего дня */
function ahead(task: WithId<Task>, marks: Marks, today: number): Step | null {
  const r = task.rule;
  const own = marks.get(task.id);
  const at = (slot: string, min: number | null, day: number | null): Step => ({ line: { task, slot, min, done: false }, day });
  if (r.type === "once") {
    if (own?.has(ONCE)) return null;
    if (r.backlog) return at(ONCE, null, null);
    const day = parseDate(r.date)!;
    return day > today ? at(ONCE, r.week ? null : slotsOf(task)[0] ?? null, day) : null;
  }
  for (let d = today + 1; d < today + 800; d++) {
    const moved = movedOn(task, marks, d);
    if (moved) {
      const step = at(moved, movedMin(task, moved), d);
      return { ...step, line: { ...step.line, since: parseDate(moved.slice(0, 10)) ?? undefined } };
    }
    if (!matchesDay(r, d)) continue;
    const min = slotsOf(task).find((m) => !own?.has(slotKey(d, m)) && !task.moved?.[slotKey(d, m)]);
    if (min !== undefined) return at(slotKey(d, min), min, d);
  }
  return null;
}

export function progress(goal: string, tasks: WithId<Task>[], marks: Marks, today: number, tz: string): Progress {
  const own = tasks.filter((x) => x.goal === goal && !isEvent(x));
  const v = buildDay(own, marks, today, today, tz);
  const now = new Map<string, Step>();
  for (const line of [...v.allDay, ...v.timed, ...v.week]) if (!now.has(line.task.id)) now.set(line.task.id, { line, day: line.task.rule.week ? weekStart(today) : today });
  const next = own.flatMap((x) => now.get(x.id) ?? ahead(x, marks, today) ?? []);
  // Дела на неделю стоят после дел с днём на этой же неделе
  const order = ({ line, day }: Step) => (day === null ? Infinity : line.task.rule.week ? day + 6.5 : day);
  next.sort((a, b) => order(a) - order(b) || 0);
  let done = 0;
  let last: number | null = null;
  for (const x of own) for (const m of marks.get(x.id)?.values() ?? []) {
    if (m.off) continue;
    done++;
    last = Math.max(last ?? 0, localDay(m.at, tz));
  }
  return { next, done, last, idle: !next.some((x) => x.day !== null) && (last === null || last < weekStart(today)) };
}

export const inFocus = (g: Goal) => !!g.focus && !g.done;
/** Есть ли в этом году цель в фокусе без шага на неделю */
export const needsStep = (goals: WithId<Goal>[], tasks: WithId<Task>[], marks: Marks, today: number, tz: string) =>
  goals.some((g) => g.year === dayParts(today).y && inFocus(g) && progress(g.id, tasks, marks, today, tz).idle);
