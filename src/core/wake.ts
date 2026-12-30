/**
 * Когда будить устройство и что показать. Считается здесь, на устройстве: серверу уходят только моменты.
 * Дела и события по времени — в своё время, остальные — одним утренним сообщением.
 */
import { buildDay, isEvent, type Line, type Marks } from "./day";
import { t } from "./lang";
import { fmtMinutes, localDay, localToUtc } from "./schedule";
import type { Snooze, Task, WithId } from "./types";

export const AHEAD_DAYS = 60;
export const MAX_TIMES = 500;
export const MORNING = 9 * 60;
/** Настойчивое напоминание: каждые 5 минут, ещё 12 раз */
export const NAG_EVERY = 5 * 60_000;
export const NAG_TIMES = 12;
/** Повторы считаем только на ближайшие дни: список моментов ограничен, а обновляется он при каждом сигнале */
const NAG_DAYS = 2;

export interface Plan { tasks: WithId<Task>[]; marks: Marks; snoozes: Map<string, WithId<Snooze>>; tz: string; morning: number }
/** Одно уведомление. open — какое дело открыть по нажатию (дело и срабатывание) */
export interface Alert { at: number; tag: string; title: string; body: string; open?: { task: string; slot: string } }

export const snoozeKey = (task: string, slot: string) => `${task} ${slot}`;

/** Повторы после first, но не позже until — там у дела следующее срабатывание */
const repeats = (first: Alert, until = Infinity): Alert[] =>
  Array.from({ length: NAG_TIMES }, (_, i) => ({ ...first, at: first.at + (i + 1) * NAG_EVERY, body: t.alert.repeat(first.body) })).filter((a) => a.at < until);

function alertsOfDay(p: Plan, day: number, nag = true): Alert[] {
  // «Сегодня» для расчёта — сам этот день: так дело «до отметки» напоминает каждое утро, пока не отмечено
  const v = buildDay(p.tasks, p.marks, day, day, p.tz);
  const alert = (l: Line): Alert => ({ at: localToUtc(day, l.min!, p.tz), tag: snoozeKey(l.task.id, l.slot), title: l.task.title, body: t.alert.at(fmtMinutes(l.min!)), open: { task: l.task.id, slot: l.slot } });
  // О том, что прошло ещё до записи события, не напоминаем
  const soon = v.events.filter((l) => localToUtc(day, l.min ?? p.morning, p.tz) > l.task.created);
  const out: Alert[] = soon.filter((l) => l.min !== null).map(alert);
  out.push(...v.timed.flatMap((l, i) => {
    const first = alert(l);
    // Отложили — прежние повторы не нужны, они начнутся заново от нового времени
    if (!nag || !l.task.nag || (p.snoozes.get(first.tag)?.until ?? 0) > first.at) return [first];
    const next = v.timed.slice(i + 1).find((x) => x.task.id === l.task.id);
    return [first, ...repeats(first, next && localToUtc(day, next.min!, p.tz))];
  }));
  const events = soon.filter((l) => l.min === null);
  const whole = [...events, ...v.allDay];
  if (whole.length) {
    const at = localToUtc(day, p.morning, p.tz);
    const one = whole.length === 1;
    out.push({
      at, tag: "morning",
      title: one ? whole[0].task.title : t.alert.todayCount(v.allDay.length, events.length),
      body: one ? (events.length ? t.alert.todayEvent : t.alert.todayOne) : whole.map((l) => l.task.title).join(", "),
      ...(one && { open: { task: whole[0].task.id, slot: whole[0].slot } }),
    });
  }
  return out;
}

function snoozed(p: Plan): Alert[] {
  const out: Alert[] = [];
  for (const s of p.snoozes.values()) {
    const task = p.tasks.find((x) => x.id === s.task);
    if (!task || isEvent(task) || p.marks.get(s.task)?.has(s.slot)) continue;
    const first: Alert = { at: s.until, tag: snoozeKey(s.task, s.slot), title: task.title, body: t.alert.again, open: { task: s.task, slot: s.slot } };
    out.push(first, ...(task.nag && !task.rule.allDay ? repeats(first) : []));
  }
  return out;
}

/** Время, которое дали на дело, вышло. Один раз: повторять незачем */
const overtime = (p: Plan): Alert[] => p.tasks.flatMap((task) => (!task.est || isEvent(task) ? [] : Object.entries(task.started ?? {})
  .filter(([slot]) => !p.marks.get(task.id)?.has(slot))
  .map(([slot, at]) => ({ at: at + task.est! * 60_000, tag: `over ${snoozeKey(task.id, slot)}`, title: task.title, body: t.alert.over, open: { task: task.id, slot } }))));

/** Моменты, когда будить, строго после now */
export function wakeTimes(p: Plan, now: number): number[] {
  const today = localDay(now, p.tz);
  const all = [...snoozed(p), ...overtime(p)].map((a) => a.at);
  // Со вчера: повторы позднего дела переходят за полночь
  for (let d = today - 1; d <= today + AHEAD_DAYS; d++) all.push(...alertsOfDay(p, d, d <= today + NAG_DAYS).map((a) => a.at));
  return [...new Set(all.filter((x) => x > now))].sort((a, b) => a - b).slice(0, MAX_TIMES);
}

/** Что показать по сигналу: всё, чьё время наступило после прошлого показа */
export function due(p: Plan, last: number, now: number): Alert[] {
  const days = [...new Set([localDay(last, p.tz) - 1, localDay(last, p.tz), localDay(now, p.tz) - 1, localDay(now, p.tz)])];
  const all = [...days.flatMap((d) => alertsOfDay(p, d)), ...snoozed(p), ...overtime(p)].filter((a) => a.at > last);
  const ready = all.filter((a) => a.at <= now + 5_000);
  // Часы телефона могут немного отставать от сервера
  const found = (ready.length ? ready : all.filter((a) => a.at <= now + 90_000)).sort((a, b) => a.at - b.at);
  // Накопилось несколько повторов одного дела — показываем последний
  return found.filter((a, i) => !found.slice(i + 1).some((x) => x.tag === a.tag));
}
