/** Раскрытая карточка стоит там, где её открыли: дата, повтор, время, «жду» и блок уносят дело, только когда её закроют. Кнопки дня закрывают её сами */
import { useEffect, useRef, useState } from "react";

export type Lists<T> = Record<string, T[]>;
export type Place = { at: string; index: number };

export function placeOf<T>(lists: Lists<T>, item: T): Place | null {
  for (const [at, list] of Object.entries(lists)) if (list.includes(item)) return { at, index: list.indexOf(item) };
  return null;
}

/** Те же списки, но строка item стоит на месте place, где бы ни была на самом деле */
export function stay<T>(lists: Lists<T>, item: T, { at, index }: Place): Lists<T> {
  if (!lists[at]) return lists;
  const out = Object.fromEntries(Object.entries(lists).map(([k, list]) => [k, list.filter((x) => x !== item)]));
  out[at].splice(index, 0, item);
  return out;
}

/**
 * open — что раскрыто (другое значение — другая карточка), found — эта строка в списках, если она в них есть.
 * lost — какой показать строку, которой в списках уже нет; last — какой её видели там последний раз.
 * free — строку больше не держим: например, дело отметили; first — какой она была, когда её раскрыли.
 */
export function useStay<T>(open: unknown, lists: Lists<T>, found: T | undefined, lost: (last: T) => T | undefined, free: (item: T, first: T) => boolean = () => false): { lists: Lists<T>; shown?: T } {
  const [held, setHeld] = useState<{ open: unknown; place: Place; first: T } | null>(null);
  const last = useRef(found);
  useEffect(() => { if (found) last.current = found; });
  if (open === null) {
    if (held) setHeld(null);
    return { lists };
  }
  if (held?.open !== open) {
    const place = found && placeOf(lists, found);
    if (place) setHeld({ open, place, first: found });
    return { lists, shown: found };
  }
  const item = found ?? lost(last.current ?? held!.first);
  if (!item || free(item, held!.first)) return { lists, shown: found };
  return { lists: stay(lists, item, held!.place), shown: item };
}
