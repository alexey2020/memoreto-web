/** Похвала после отметки: когда хвалить и готовые фразы. «Иногда» — как в боте. Нейропохвала — в neuro.ts. */
import { t } from "./lang";
import type { PraiseMode } from "./types";

/** Сколько отметок подряд прошло без похвалы и какая фраза была последней */
let skipped = 0;
let last = -1;

/** Хвалить ли в этот раз. «Иногда» — примерно каждая третья отметка, но не реже раза в четыре */
export function shouldPraise(mode: PraiseMode, rand = Math.random): boolean {
  if (mode === "off") return false;
  if (mode === "sometimes" && skipped < 3 && rand() >= 0.3) return skipped++, false;
  skipped = 0;
  return true;
}

/** Готовая фраза; одну и ту же дважды подряд не говорим */
export function readyPraise(rand = Math.random): string {
  const list = t.praise;
  let i = Math.floor(rand() * (list.length - 1));
  if (i >= last && last >= 0) i++;
  last = i % list.length;
  return list[last];
}
