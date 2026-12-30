/** Escape сворачивает раскрытое: одно нажатие — одно, начиная с открытого последним (вопрос в карточке, шаг в цели) */
import { useEffect, useRef } from "react";

const opened: { current: (() => void) | null }[] = [];

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  // Строку тянут: Escape возвращает её на место (drag.ts)
  const top = opened.at(-1);
  if (!top || document.querySelector(".sorting")) return;
  e.preventDefault();
  // Поле дописывает своё, когда теряет фокус, — как при нажатии мимо
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  top.current?.();
}

/** fold — свернуть; null — сворачивать нечего или нельзя */
export function useEscape(fold: (() => void) | null) {
  const now = useRef(fold);
  useEffect(() => { now.current = fold; });
  const on = !!fold;
  useEffect(() => {
    if (!on) return;
    if (!opened.length) addEventListener("keydown", onKey);
    opened.push(now);
    return () => {
      opened.splice(opened.indexOf(now), 1);
      if (!opened.length) removeEventListener("keydown", onKey);
    };
  }, [on]);
}
