/** Перенос по умолчанию: разовое дело на день ждёт отметки и само переходит на следующий день. В карточке его можно выключить. */
import { isEvent, ONCE } from "./day";
import { localDay, parseDate, type Rule } from "./schedule";
import { getSnapshot, saveShared, TZ, write } from "./store";
import type { Data } from "./types";

/** Включить перенос. Записанное на прошедший день остаётся в нём, у повторов перенос включают сами */
export const carried = (r: Rule, today: number): Rule =>
  r.type === "once" && !r.week && !r.backlog && parseDate(r.date)! >= today ? { ...r, carry: true } : r;

/**
 * Дела на сегодня и дальше, записанные до 24.12.2026, когда переноса по умолчанию не было. Один раз на все устройства (вернёт true, если записано):
 * потом выключенный перенос — уже выбор человека. С синхронизацией вызывать после обмена, иначе устаревшая копия дела затёрла бы свежую правку.
 */
export async function carryOld(): Promise<boolean> {
  const s = getSnapshot();
  if (s.status !== "ready" || s.carried) return false;
  const today = localDay(Date.now(), TZ);
  const changes = s.tasks.flatMap(({ id, ...task }): [string, Data][] => {
    if (isEvent(task) || task.rule.carry || s.marks.get(id)?.has(ONCE)) return [];
    const rule = carried(task.rule, today);
    return rule === task.rule ? [] : [[id, { ...task, rule }]];
  });
  if (changes.length) await write(changes);
  await saveShared({ carried: true });
  return true;
}
