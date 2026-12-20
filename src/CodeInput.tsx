import { editCode, template } from "./core/codefield";

/** Бледный образец лежит под полем: введённое его закрывает, остаток виден всё время */
export function CodeInput({ value, onChange, label, length = 28, fill }: { value: string; onChange: (v: string) => void; label: string; length?: number; /** Пусть браузер подставит код из паролей: как пароль (код без пароля) или как имя (к нему пароль) */ fill?: "current-password" | "username" }) {
  return (
    <div className="codefield">
      <div className="ghost" aria-hidden="true"><span>{value}</span>{template(length).slice(value.length)}</div>
      <input value={value} aria-label={label} name={fill === "username" ? "username" : fill ? "password" : undefined} autoComplete={fill ?? "off"} autoCorrect="off" autoCapitalize="characters" spellCheck={false}
        onChange={(e) => {
          const el = e.target;
          const r = editCode(value, el.value, el.selectionStart ?? el.value.length, (e.nativeEvent as InputEvent).inputType === "deleteContentForward", length);
          // Ставим сами, до React: иначе курсор прыгнет в конец
          el.value = r.value;
          el.setSelectionRange(r.caret, r.caret);
          onChange(r.value);
        }} />
    </div>
  );
}
