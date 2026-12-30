import { fmtMinutes, parseTime } from "./schedule";

/** Что набрали в поле времени: «1830», «930», «9», «18.30» → «ЧЧ:ММ». Пусто — "", невозможное время — null */
export function readTime(text: string): string | null {
  const s = text.trim();
  if (!s) return "";
  const parts = /^(\d{1,2})[:.,\s-]+(\d{0,2})$/.exec(s);
  const tries = parts ? [[parts[1], parts[2]]]
    : !/^\d{1,4}$/.test(s) ? []
    : s.length < 3 ? [[s, ""]]
    : s.length === 4 ? [[s.slice(0, 2), s.slice(2)]]
    // «930» — 9:30, а «183» — ещё не дописанные 18:3…
    : [[s[0], s.slice(1)], [s.slice(0, 2), s[2]]];
  for (const [h, m] of tries) {
    const min = parseTime(`${h}:${m.padStart(2, "0")}`);
    if (min !== null) return fmtMinutes(min);
  }
  return null;
}

/** Стрелки вверх и вниз: часы или минуты по кругу, соседнее не меняется */
export function stepTime(time: string, part: "h" | "m", by: 1 | -1): string {
  const min = parseTime(time);
  if (min === null) return "09:00";
  const h = Math.floor(min / 60), m = min % 60;
  return fmtMinutes(part === "h" ? ((h + by + 24) % 24) * 60 + m : h * 60 + ((m + by + 60) % 60));
}
