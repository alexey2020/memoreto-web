import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Отступ подсказки от значка и от края окна */
const GAP = 6, EDGE = 8;

/** Подсказка при наведении мышью. Своя, а не title: браузер показывает title с задержкой, которую не изменить */
export function useTip(text?: string, below = false) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const hide = () => setAt(null);
  // Над значком; не помещается или так просили (below) — под ним. По краям не выходит за окно
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !at) return;
    const { width, height } = el.getBoundingClientRect();
    const x = Math.max(EDGE, Math.min(at.left + at.width / 2 - width / 2, document.documentElement.clientWidth - width - EDGE));
    const y = below || at.top - GAP - height < EDGE ? at.bottom + GAP : at.top - GAP - height;
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }, [at, text, below]);
  // Список прокрутили — значок уехал из-под подсказки
  useEffect(() => {
    if (!at) return;
    addEventListener("scroll", hide, true);
    return () => removeEventListener("scroll", hide, true);
  }, [at]);
  return {
    on: {
      onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === "mouse" && !e.buttons) setAt(e.currentTarget.getBoundingClientRect()); },
      onPointerLeave: hide,
      onPointerDown: hide,
    },
    shown: at && text && createPortal(<div ref={box} className="tip" aria-hidden="true">{text}</div>, document.body),
  };
}
