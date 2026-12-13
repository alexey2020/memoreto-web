import { LANGS, lang, t, type Lang } from "./core/lang";
import { setLang } from "./core/store";

/** Каждый язык назван на нём самом: кнопку найдёт и тот, кто не понимает остального */
export const Languages = ({ onPick }: { onPick?: () => void }) => (
  <div className="chips" role="group" aria-label={t.settings.language}>
    {LANGS.map(([l, name]: [Lang, string]) => (
      <button key={l} className={l === lang ? "chip on" : "chip"} aria-pressed={l === lang} lang={l} onClick={() => { onPick?.(); void setLang(l); }}>{name}</button>
    ))}
  </div>
);
