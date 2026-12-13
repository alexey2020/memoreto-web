/** Порядок дел в списках. Пока дело не двигали, его место — по времени создания, поэтому новые встают в конец. */
import type { Task, WithId } from "./types";

type Placed = Pick<WithId<Task>, "id" | "pos" | "created">;
export const place = (t: Pick<Task, "pos" | "created">) => t.pos ?? t.created;
export const byPlace = (a: Placed, b: Placed) => place(a) - place(b) || a.created - b.created || a.id.localeCompare(b.id);

/**
 * Новые места, чтобы дело id встало в видимом списке на позицию to.
 * Обычно меняется только оно само; соседей сдвигаем, лишь когда между ними нет промежутка.
 */
export function reorder(list: Placed[], id: string, to: number): [string, number][] {
  const from = list.findIndex((t) => t.id === id);
  if (from < 0 || from === to) return [];
  const rest = list.filter((t) => t.id !== id);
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
