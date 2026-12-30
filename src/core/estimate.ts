import { t } from "./lang";

/**
 * Оценка времени на дело: несколько готовых значений, каждое вдвое больше предыдущего.
 * 0 — дело на контроле, времени не займёт («получить возврат долга»); null — ещё не оценили.
 */
export const ESTIMATES = [15, 30, 60, 120, 240, 0];

/** Следующая оценка по кругу: 15м → 30м → 1ч → 2ч → 4ч → без оценки. После «жду» и без оценки — с начала */
export const nextEstimate = (est: number | null | undefined): number | null => {
  const times = ESTIMATES.filter((m) => m > 0);
  return est ? times.find((m) => m > est) ?? null : times[0];
};

/** Коротко, рядом с делом и на кнопке: «30м», «2ч» */
export const fmtEstimate = (min: number) => (!min ? "0" : min % 60 ? `${min}${t.estimate.min}` : `${min / 60}${t.estimate.hour}`);

/**
 * Сумма по делам дня: «1 ч 30 м», а если часть дел без оценки — «1 ч 30 м + ?».
 * end — во сколько всё закончится: «1 ч 30 м · до 19:40 + ?».
 * Дела с оценкой 0 ничего не добавляют. Складывать нечего — пустая строка.
 */
export function estimateTotal(list: (number | null)[], end?: string): string {
  const sum = list.reduce<number>((a, x) => a + (x ?? 0), 0);
  if (!sum) return "";
  const h = Math.floor(sum / 60);
  const m = sum % 60;
  return `${[h && `${h} ${t.estimate.hour}`, m && `${m} ${t.estimate.min}`].filter(Boolean).join(" ")}${end ? ` · ${t.estimate.until(end)}` : ""}${list.some((x) => x === null) ? " + ?" : ""}`;
}

/**
 * Во сколько закончатся дела, если делать их подряд с этой минуты. Не раньше, чем последнее дело со временем.
 * «Жду» (оценка 0) не считаем. Дальше суток вперёд время на часах ничего бы не сказало — undefined.
 */
export function finishAt(lines: { min: number | null; task: { est: number | null } }[], now: number): number | undefined {
  const own = lines.filter((l) => l.task.est !== 0);
  const end = Math.max(own.reduce((a, l) => a + (l.task.est ?? 0), now), ...own.map((l) => (l.min ?? 0) + (l.min === null ? 0 : l.task.est ?? 0)));
  return end - now < 1440 ? end % 1440 : undefined;
}
