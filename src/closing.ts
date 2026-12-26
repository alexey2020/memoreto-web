import { useEffect, useRef, useState } from "react";
import { finish } from "./core/actions";
import type { Line } from "./core/day";

/** Сначала видна галочка, потом строка тает и складывается */
const LOOK = 350;
const FOLD = 250;
const CALM = matchMedia("(prefers-reduced-motion: reduce)");

/**
 * Запись в базу не успевает, если страницу закрыли сразу после нажатия. Поэтому в момент нажатия остаётся след —
 * только номера дел, без названий, — и при следующем открытии отметка доводится до конца.
 */
const TRACE = "closing";
type Trace = Record<string, string>;
const trace = (): Trace => { try { return JSON.parse(localStorage.getItem(TRACE) ?? "{}") as Trace; } catch { return {}; } };
function keep(id: string, slot?: string) {
  const { [id]: _, ...rest } = trace();
  const all = slot === undefined ? rest : { ...rest, [id]: slot };
  try { if (Object.keys(all).length) localStorage.setItem(TRACE, JSON.stringify(all)); else localStorage.removeItem(TRACE); } catch { /* без следа — как раньше */ }
}
const complete = (line: { task: { id: string }; slot: string }) => void finish(line).then(() => keep(line.task.id));
/** При запуске: отметки, которые не успели записаться */
export const finishLeft = () => Object.entries(trace()).forEach(([id, slot]) => complete({ task: { id }, slot }));

/** Строка и заголовок раздела, если других дел в нём не остаётся */
function fold(row: HTMLElement): Animation[] {
  const section = row.closest("section");
  const last = section && !section.querySelector(".task:not(.closing)");
  const heading = last ? section.querySelector("h2") : null;
  return [row, ...(heading ? [heading] : [])].map((el) => {
    const { height, marginTop, marginBottom } = getComputedStyle(el);
    el.style.overflow = "hidden";
    const a = el.animate([{ height, marginTop, marginBottom, opacity: 1 }, { height: "0px", marginTop: "0px", marginBottom: "0px", opacity: 0 }], { duration: FOLD, easing: "ease-in-out", fill: "forwards" });
    a.oncancel = () => { el.style.overflow = ""; };
    return a;
  });
}

/** Отметка «сделано» с анимацией. Повторное нажатие, пока строка видна, её снимает. onEnd — отметка поставлена, строку сложили */
export function useClosing(line: Line, onEnd: () => void) {
  const end = useRef(onEnd);
  useEffect(() => { end.current = onEnd; });
  const row = useRef<HTMLLIElement>(null);
  const [closing, setClosing] = useState<Line | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    if (!closing) return;
    cancelled.current = false;
    let saved = false;
    const save = () => {
      if (saved || cancelled.current) return;
      saved = true;
      complete(closing);
    };
    let moves: Animation[] = [];
    const folding = setTimeout(() => { if (!CALM.matches) moves = fold(row.current!); }, LOOK);
    const ending = setTimeout(() => { save(); setClosing(null); end.current(); }, LOOK + FOLD);
    // Страницу закрывают или сворачивают — ждать нельзя
    const hide = () => { if (document.hidden) save(); };
    document.addEventListener("visibilitychange", hide, true);
    addEventListener("pagehide", save);
    return () => {
      clearTimeout(folding);
      clearTimeout(ending);
      document.removeEventListener("visibilitychange", hide, true);
      removeEventListener("pagehide", save);
      moves.forEach((a) => a.cancel());
      // Ушли на другой день или экран: строки уже нет, а отметка нужна
      save();
    };
  }, [closing]);

  const close = () => {
    cancelled.current = !!closing;
    keep(line.task.id, closing ? undefined : line.slot);
    setClosing(closing ? null : line);
  };
  return [row, !!closing, close] as const;
}
