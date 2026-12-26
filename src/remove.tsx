/** «Удалить» с подтверждением на том же месте: первое нажатие меняет кнопку на «Точно удалить?», второе удаляет */
import { useEffect, useRef, useState } from "react";
import { t } from "./core/lang";

/** Столько подтверждение не отвечает на нажатия: иначе двойной щелчок удалил бы сразу */
export const GUARD_MS = 400;

/** press — нажатие кнопки или клавиши Delete; держат клавишу (repeat) — не считается */
export function useRemove(act: () => void) {
  const [sure, setSure] = useState(false);
  const last = useRef(0);
  const button = useRef<HTMLButtonElement>(null);
  const press = (repeat = false) => {
    if (repeat) return;
    const now = performance.now();
    const early = now - last.current < GUARD_MS;
    last.current = now;
    if (!sure) {
      setSure(true);
      // Клавишей Delete удаляют и тогда, когда кнопки не видно; а с фокусом на ней сработает Enter
      button.current?.focus({ preventScroll: true });
      button.current?.scrollIntoView({ block: "nearest" });
    } else if (!early) act();
  };
  useEffect(() => {
    if (!sure) return;
    const away = (e: Event) => { if (!button.current?.contains(e.target as Node)) setSure(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setSure(false); } };
    // До остальных обработчиков: нажатие на другую кнопку тоже отменяет вопрос. Ушли клавишей Tab — тоже
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("focusin", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("focusin", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [sure]);
  return {
    press,
    button: (
      <button ref={button} type="button" className={sure ? "btn danger sure" : "btn danger"} onClick={() => press()}
        // Enter держат — браузер повторяет нажатия
        onKeyDown={(e) => { if (e.repeat && e.key === "Enter") e.preventDefault(); }}>{sure ? t.card.removeSure : t.card.remove}</button>
    ),
  };
}
