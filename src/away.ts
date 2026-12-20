/** Нажатие мимо сворачивает раскрытую карточку: по фону вокруг списков */
import { useEffect, useRef } from "react";

/** Всё, что само что-то делает или показывает; остальное — фон */
const BUSY = ".task, .add, .welcome, nav, a, button, input, textarea, select, label, summary, [role]";
const empty = (x: EventTarget | null) => x instanceof Element && !x.closest(BUSY);

/** fold — свернуть; null — сворачивать нечего или нельзя */
export function useAway(fold: (() => void) | null) {
  const now = useRef(fold);
  useEffect(() => { now.current = fold; });
  const on = !!fold;
  useEffect(() => {
    if (!on) return;
    // Слушаем #root, а не document: до него Safari на айфоне нажатия по фону не доносит
    const root = document.getElementById("root")!;
    // Начали внутри карточки и отпустили снаружи — это выделяли текст, а не нажимали на фон
    let started = false;
    const down = (e: Event) => { started = empty(e.target); };
    const click = (e: Event) => { if (started && empty(e.target) && !String(getSelection())) now.current?.(); };
    root.addEventListener("pointerdown", down);
    root.addEventListener("click", click);
    return () => { root.removeEventListener("pointerdown", down); root.removeEventListener("click", click); };
  }, [on]);
}

/** Столько справа от текста ещё считается текстом: чтобы поставить курсор в конец */
const NEAR = 16;

/** Нажали в поле правее текста на этой строке. Строки поля браузер не показывает — раскладываем такую же копию */
export function pastText(field: HTMLTextAreaElement, x: number, y: number): boolean {
  if (!field.value) return false;
  const box = field.getBoundingClientRect();
  const { font, lineHeight, letterSpacing, padding } = getComputedStyle(field);
  const copy = document.createElement("div");
  Object.assign(copy.style, { font, lineHeight, letterSpacing, padding, position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, boxSizing: "border-box", whiteSpace: "pre-wrap", overflowWrap: "anywhere", visibility: "hidden" });
  copy.textContent = field.value;
  document.body.append(copy);
  const text = document.createRange();
  text.selectNodeContents(copy);
  // Строка, ближайшая к нажатию по высоте: над первой и под последней есть поля
  const far = (r: DOMRect) => Math.abs((r.top + r.bottom) / 2 - y);
  const line = [...text.getClientRects()].reduce((a, b) => (far(b) < far(a) ? b : a));
  copy.remove();
  return x > line.right + NEAR;
}
