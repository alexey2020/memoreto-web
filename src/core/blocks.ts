/** Блоки экрана дня: встроенные и свои, в том порядке, в каком их расставил человек */
import type { Block, WithId } from "./types";

/** Встроенные, в обычном порядке. «goals» можно скрыть, остальные видны всегда: в них дела */
export const BUILTIN = ["goals", "events", "timed", "day", "week", "wait", "done"] as const;
export type Builtin = (typeof BUILTIN)[number];

/** Сохранённый порядок — без повторов и удалённых блоков. Чего в нём нет, встаёт на обычное место: свои — сразу под «В течение дня» */
export function blockOrder(saved: unknown, blocks: Pick<WithId<Block>, "id">[]): string[] {
  const own = blocks.map((b) => b.id);
  const out = [...new Set<string>(Array.isArray(saved) ? saved : [])].filter((x) => own.includes(x) || (BUILTIN as readonly string[]).includes(x));
  BUILTIN.forEach((x, i) => {
    if (!out.includes(x)) out.splice(i ? out.indexOf(BUILTIN[i - 1]) + 1 : 0, 0, x);
  });
  let at = out.indexOf("day") + 1;
  while (own.includes(out[at])) at++;
  out.splice(at, 0, ...own.filter((x) => !out.includes(x)));
  return out;
}
