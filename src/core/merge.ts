/**
 * Одну запись изменили на двух устройствах. base — последняя общая версия (её может не быть).
 * Разные поля сохраняются оба; одно и то же поле — берём более позднюю правку;
 * удаление против правки — запись остаётся, чтобы ничего не потерять.
 */
import type { Data } from "./types";

export interface Side { data: Data; at: number }

const norm = (x: unknown): unknown =>
  Array.isArray(x) ? x.map(norm)
    : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, norm(v)]))
    : x;
const text = (x: unknown) => JSON.stringify(norm(x)) ?? "";
export const same = (a: unknown, b: unknown) => text(a) === text(b);

export function merge(base: Data | null, ours: Side, theirs: Side): Data {
  const [a, b] = [ours.data, theirs.data];
  if (same(a, b)) return b;
  // Настройки есть у каждого устройства своё: сделанный там и тут выбор складываем
  if (!base && a.k === "set" && b.k === "set") base = { k: "set" };
  if (base && same(base, a)) return b;
  if (base && same(base, b)) return a;
  if (a.k === "gone") return b;
  if (b.k === "gone") return a;
  // Время одинаковое — выбираем по содержимому, чтобы оба устройства решили одинаково
  const weWin = ours.at !== theirs.at ? ours.at > theirs.at : text(a) > text(b);
  if (!base || base.k !== a.k || a.k !== b.k) return weWin ? a : b;
  const [o, x, y] = [base, a, b] as unknown as Record<string, unknown>[];
  const out: Record<string, unknown> = {};
  for (const f of new Set([...Object.keys(x), ...Object.keys(y)])) {
    const v = same(x[f], o[f]) ? y[f] : same(y[f], o[f]) ? x[f] : weWin ? x[f] : y[f];
    if (v !== undefined) out[f] = v;
  }
  return out as unknown as Data;
}
