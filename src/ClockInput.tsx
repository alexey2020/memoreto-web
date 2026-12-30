import { useLayoutEffect, useRef, useState } from "react";
import { readTime, stepTime } from "./core/clockfield";
import { t } from "./core/lang";
import { touch } from "./keys";

/**
 * Поле времени. На компьютере своё, всегда в 24 часах: у поля браузера AM/PM зависит от настроек системы.
 * На телефоне остаётся поле браузера: там барабан, набирать цифры неудобно.
 */
export function ClockInput(p: { value: string; label?: string; onChange: (v: string) => void; onBlur: () => void }) {
  const [wheel] = useState(touch);
  if (!wheel) return <Digits {...p} />;
  return (
    <span className={p.value ? "time" : "time unset"}>
      {/* Пустое поле времени на айфоне не показывает ничего, а placeholder у таких полей не работает */}
      {!p.value && <span className="format" aria-hidden="true">{t.card.timeFormat}</span>}
      <input type="time" aria-label={p.label} value={p.value} onChange={(e) => p.onChange(e.target.value)} onBlur={p.onBlur} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
    </span>
  );
}

function Digits({ value, label, onChange, onBlur }: { value: string; label?: string; onChange: (v: string) => void; onBlur: () => void }) {
  // Набранное, пока поле в работе; null — показываем само время
  const [text, setText] = useState<string | null>(null);
  const before = useRef(value);
  const el = useRef<HTMLInputElement>(null);
  const select = useRef<[number, number] | null>(null);
  useLayoutEffect(() => {
    if (select.current) el.current?.setSelectionRange(...select.current);
    select.current = null;
  });
  const type = (raw: string) => {
    const time = readTime(raw);
    setText(/^\d{4}$/.test(raw) && time ? time : raw);
    // Невозможное время не сохраняется: остаётся то, что было
    onChange(time ?? before.current);
  };
  return (
    <input type="text" className="clock" inputMode="numeric" autoComplete="off" maxLength={5} placeholder={t.card.timeFormat} ref={el} aria-label={label} value={text ?? value}
      onFocus={(e) => { before.current = value; e.currentTarget.select(); }}
      onChange={(e) => type(e.target.value)}
      onBlur={() => { setText(null); onBlur(); }}
      onKeyDown={(e) => {
        if (e.key === "Enter") return e.currentTarget.blur();
        if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        const hours = (e.currentTarget.selectionStart ?? 0) < 3;
        const next = stepTime(readTime(text ?? value) ?? before.current, hours ? "h" : "m", e.key === "ArrowUp" ? 1 : -1);
        select.current = hours ? [0, 2] : [3, 5];
        setText(next);
        onChange(next);
      }} />
  );
}
