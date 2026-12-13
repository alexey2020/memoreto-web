/** Нейрофункции: всё, для чего открытый текст уходит с устройства. Включает человек, по умолчанию выключены. */
import { lang } from "./lang";
import { fmtDay, localMinutes, matchesDay, slotMinutes, fmtMinutes } from "./schedule";
import type { Marks } from "./day";
import { getSnapshot, saveShared } from "./store";
import type { Neuro, PraiseMode, Task, WithId } from "./types";

/** Что есть сейчас. Появится новое — само оно не включится: человек соглашался только на то, что в его списке. */
export const NEURO: Neuro[] = ["praise", "parse"];
export const neuroOn = (f: Neuro) => getSnapshot().neuro.includes(f);
export const setNeuro = (on: boolean, list = NEURO) => saveShared({
  neuro: NEURO.filter((f) => (list.includes(f) ? on : neuroOn(f))),
  // До 13.12.2026 «выключена» записывалась отдельно от согласия: включаем — значит, снова хвалит
  ...(on && list.includes("praise") && getSnapshot().praise === "off" && { praise: "sometimes" as const }),
});
/** Одна настройка похвалы: «иногда» и «всегда» — это и согласие на Claude */
export const setPraise = (mode: PraiseMode) => saveShared({
  neuro: NEURO.filter((f) => (f === "praise" ? mode !== "off" : neuroOn(f))),
  ...(mode !== "off" && { praise: mode }),
});

const LOOK_BACK = 60;
/** Сколько раз подряд дело отмечено, считая этот */
export function streak(task: WithId<Task>, slot: string, marks: Marks): number {
  const r = task.rule;
  const day = Date.parse(slot.slice(0, 10)) / 86_400_000;
  if (r.type === "once" || !Number.isInteger(day)) return 1;
  const own = marks.get(task.id);
  let n = 1;
  for (let d = day; d > day - LOOK_BACK; d--) {
    if (!matchesDay(r, d)) continue;
    const slots = r.allDay ? [fmtDay(d)] : slotMinutes(r).map((m) => `${fmtDay(d)} ${fmtMinutes(m)}`).reverse();
    for (const x of slots) {
      if (x >= slot) continue;
      if (!own?.has(x)) return n;
      n++;
    }
  }
  return n;
}

export function dayPart(min: number) {
  if (min >= 300 && min < 720) return "morning";
  if (min >= 720 && min < 1020) return "afternoon";
  return min >= 1020 && min < 1380 ? "evening" : "night";
}

/** Похвала за это дело; "" — хвалить не стоит; null — не получилось */
export async function askPraise(task: WithId<Task>, slot: string, tz: string): Promise<string | null> {
  const body = { title: task.title, lang, part: dayPart(localMinutes(Date.now(), tz)), streak: streak(task, slot, getSnapshot().marks) };
  try {
    const res = await fetch(`/api/praise${getSnapshot().stats ? "" : "?uncounted"}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const { text } = (await res.json()) as { text?: unknown };
    return typeof text === "string" ? text.slice(0, 200) : null;
  } catch {
    return null;
  }
}
