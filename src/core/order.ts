/** Порядок дел в списках. Пока дело не двигали, его место — по времени создания, поэтому новые встают в конец. В бэклоге наоборот: новые сверху. */
import type { Task, WithId } from "./types";

/** Дело или цель */
type Placed = Pick<WithId<Task>, "id" | "pos" | "created">;
export const place = (t: Pick<Task, "pos" | "created">) => t.pos ?? t.created;
export const byPlace = (a: Placed, b: Placed) => place(a) - place(b) || a.created - b.created || a.id.localeCompare(b.id);

/** Места над всеми делами бэклога для n новых, сверху вниз */
export function backlogTop(tasks: Task[], n = 1): number[] {
  const top = tasks.reduce((min, x) => (x.rule.backlog ? Math.min(min, place(x)) : min), Date.now());
  return Array.from({ length: n }, (_, i) => top - (n - i) * 1000);
}

/**
 * Новые места, чтобы дело id встало в видимом списке на позицию to.
 * Обычно меняется только оно само; соседей сдвигаем, лишь когда между ними нет промежутка.
 */
export function reorder(list: Placed[], id: string, to: number): [string, number][] {
  const from = list.findIndex((t) => t.id === id);
  if (from < 0 || from === to) return [];
  return insert(list.filter((t) => t.id !== id), id, to);
}

/**
 * Одно дело может стоять в списке несколькими строками подряд (неотмеченные месяцы).
 * Место строки → дела без повторов и место среди них.
 */
export function distinct<T extends { id: string }>(rows: T[], id: string, to: number): [T[], number] {
  const own = rows.findIndex((t) => t.id === id);
  const above = new Set(rows.filter((_, i) => i !== own).slice(0, to).map((t) => t.id));
  above.delete(id);
  return [rows.filter((t, i) => rows.findIndex((x) => x.id === t.id) === i), above.size];
}

/** То же для дела, которого в списке ещё нет. Пустой ответ — список пуст, место любое. */
export function insert(rest: Placed[], id: string, to: number): [string, number][] {
  const prev = rest[to - 1];
  const next = rest[to];
  if (!prev) return next ? [[id, place(next) - 1000]] : [];
  if (!next) return [[id, place(prev) + 1]];
  if (place(next) - place(prev) > 0.01) return [[id, (place(prev) + place(next)) / 2]];
  let last = place(prev) + 1;
  const out: [string, number][] = [[id, last]];
  for (const t of rest.slice(to)) {
    if (place(t) > last) break;
    out.push([t.id, ++last]);
  }
  return out;
}

/** Как расставил человек: сначала названные в saved, остальные следом в прежнем порядке. Сломанный список — как будто его нет */
export function inOrder<T extends { id: string }>(saved: unknown, list: T[]): T[] {
  const at = new Map((Array.isArray(saved) ? saved : []).map((id, i) => [id, i]));
  const place = (x: T) => at.get(x.id) ?? Infinity;
  return [...list].sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)));
}
