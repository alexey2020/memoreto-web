import { useState } from "react";
import { linkify } from "./core/links";
import { useGrow } from "./grow";
import { enterKey } from "./keys";

/** Текст со ссылками правится на месте. save вернул false — текст не сохранён и остаётся в поле */
/** onEnter — Enter на компьютере: заметка готова */
export function NoteField({ text, label, max, code, save, onEnter }: { text: string; label: string; max?: number; code?: boolean; save: (text: string) => boolean | void; onEnter?: () => void }) {
  // Пока правят, в поле то, что пишут; потом — сохранённое, даже если его изменило другое устройство
  const [typed, setTyped] = useState<{ text: string; kept: boolean } | null>(null);
  const shown = typed?.text ?? text;
  const field = useGrow(shown);
  const pieces = linkify(shown);
  const linked = pieces.some((x) => x.href);
  return (
    <div className={linked ? "note linked" : "note"}>
      <textarea ref={field} aria-label={label} placeholder={label} rows={1} value={shown} maxLength={max} {...(code && { spellCheck: false, autoCapitalize: "off", autoCorrect: "off" })}
        onKeyDown={(e) => onEnter && enterKey(e, () => { e.currentTarget.blur(); onEnter(); })}
        onBlur={() => setTyped((x) => (x?.kept ? null : x))}
        onChange={(e) => setTyped({ text: e.target.value, kept: save(e.target.value) !== false })} />
      {/* Тот же текст поверх поля: нажимаются только ссылки, остальное попадает в поле */}
      {linked && <div className="links">{pieces.map((x, i) => (x.href ? <a key={i} href={x.href} target="_blank" rel="noopener noreferrer">{x.text}</a> : <span key={i} aria-hidden="true">{x.text}</span>))}</div>}
    </div>
  );
}
