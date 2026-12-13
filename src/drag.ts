/**
 * Перетаскивание строки списка за ручку: мышью, пальцем или стрелками с клавиатуры.
 * Пока тянут, строки двигает только оформление; порядок записывается один раз, когда отпустили.
 */
import { useEffect, useRef } from "react";

/** У края экрана страница прокручивается сама; снизу ещё и вкладки */
const EDGE_TOP = 70;
const EDGE_BOTTOM = 130;

export interface Grip {
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
}

/** ids — строки списка сверху вниз; move получает дело и его новое место. В списке из одной строки двигать нечего. */
export function useDrag(ids: string[], move: (id: string, to: number) => void): (i: number) => Grip | undefined {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  if (ids.length < 2) return () => undefined;

  const start = (e: React.PointerEvent<HTMLElement>, from: number) => {
    if (e.button !== 0 || !e.isPrimary || stop.current) return;
    const row = e.currentTarget.closest("li");
    const rows = [...(row?.parentElement?.children ?? [])] as HTMLElement[];
    if (!row || rows.length !== ids.length) return;
    const boxes = rows.map((r) => r.getBoundingClientRect());
    const own = boxes[from];
    const top = boxes[0].top - own.top;
    const bottom = boxes[boxes.length - 1].bottom - own.bottom;
    const pointer = e.pointerId;
    const startY = e.clientY;
    const startScroll = scrollY;
    let y = startY;
    let to = from;
    let frame = 0;

    const draw = () => {
      const dy = Math.min(bottom, Math.max(top, y - startY + scrollY - startScroll));
      row.style.transform = `translateY(${dy}px)`;
      to = from;
      rows.forEach((r, i) => {
        if (i === from) return;
        const mid = (boxes[i].top + boxes[i].bottom) / 2;
        const shift = i > from && own.bottom + dy > mid ? -own.height : i < from && own.top + dy < mid ? own.height : 0;
        if (shift) to += i > from ? 1 : -1;
        r.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    };
    const roll = () => {
      const over = y < EDGE_TOP ? y - EDGE_TOP : y > innerHeight - EDGE_BOTTOM ? y - innerHeight + EDGE_BOTTOM : 0;
      // Нажали у края и ещё не тянули — страница стоит
      if (over && Math.abs(y - startY) > 4) {
        scrollBy(0, Math.max(-14, Math.min(14, over / 5)));
        draw();
      }
      frame = requestAnimationFrame(roll);
    };
    const off = new AbortController();
    const end = (save: boolean) => {
      off.abort();
      cancelAnimationFrame(frame);
      stop.current = null;
      rows.forEach((r) => (r.style.transform = ""));
      row.classList.remove("drag");
      row.parentElement?.classList.remove("sorting");
      if (save && to !== from) move(ids[from], to);
    };
    stop.current = () => end(false);
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => addEventListener(type, fn, { signal: off.signal });
    on("pointermove", (m) => { if (m.pointerId === pointer) { y = m.clientY; draw(); } });
    on("pointerup", (m) => { if (m.pointerId === pointer) end(true); });
    on("pointercancel", (m) => { if (m.pointerId === pointer) end(false); });
    on("keydown", (k) => { if (k.key === "Escape") end(false); });
    on("blur", () => end(false));
    row.classList.add("drag");
    row.parentElement!.classList.add("sorting");
    frame = requestAnimationFrame(roll);
  };

  return (i) => ({
    onPointerDown: (e) => start(e, i),
    onKeyDown: (e) => {
      const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : -1;
      if (to < 0 || to >= ids.length || stop.current) return;
      e.preventDefault();
      const grip = e.currentTarget;
      move(ids[i], to);
      // Строка переехала в другое место страницы, и выделение могло потеряться
      requestAnimationFrame(() => grip.focus());
    },
  });
}
