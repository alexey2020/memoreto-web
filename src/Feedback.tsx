import { useEffect, useState } from "react";
import { draft, MAX_CONTACT, MAX_LETTER, MAX_SHOTS, sendLetter, shrink, type Sent } from "./core/feedback";
import { useGrow } from "./grow";
import { t } from "./core/lang";

/** Кнопка вверху настроек; форма раскрывается на её месте */
export function Feedback() {
  const [d, setD] = useState({ ...draft });
  const [state, setState] = useState<Sent | "sending" | "badShot" | "tooMany" | null>(null);
  const set = (x: Partial<typeof draft>) => { Object.assign(draft, x); setD({ ...draft }); };
  const full = !!(d.text.trim() || d.contact.trim() || d.shots.length);
  // С начатым письмом страница не обновляется сама, даже если открыт другой экран
  useEffect(() => { document.documentElement.toggleAttribute("data-busy", full); }, [full]);
  const sending = state === "sending";

  const attach = async (files: File[]) => {
    setState(null);
    for (const f of files) {
      if (draft.shots.length >= MAX_SHOTS) { setState("tooMany"); break; }
      try { set({ shots: [...draft.shots, await shrink(f)].slice(0, MAX_SHOTS) }); } catch { setState("badShot"); }
    }
  };
  // Скриншот из буфера и перетащенный мышью. Принимаем на всей странице: промах мимо поля открыл бы картинку вместо Memoreto, и письмо пропало бы
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!d.open) return;
    const off = new AbortController();
    const on = <K extends keyof WindowEventMap>(name: K, fn: (e: WindowEventMap[K]) => void) => addEventListener(name, fn, { signal: off.signal });
    const take = (files: File[]) => { if (files.length && !sending) void attach(files); };
    const withFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    on("paste", (e) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/"));
      // Из таблиц и документов вместе с текстом приходит его картинка — там нужен текст
      if (!files.length || e.clipboardData!.types.includes("text/plain")) return;
      e.preventDefault();
      take(files);
    });
    on("dragover", (e) => { if (withFiles(e)) { e.preventDefault(); setOver(true); } });
    on("dragleave", (e) => { if (!e.relatedTarget) setOver(false); });
    on("drop", (e) => { if (withFiles(e)) { e.preventDefault(); setOver(false); take([...e.dataTransfer!.files]); } });
    return () => { off.abort(); setOver(false); };
  }, [d.open, sending]);
  const send = async () => {
    setState("sending");
    const got = await sendLetter();
    if (got === "ok") set({ open: false, text: "", contact: "", shots: [] });
    // Текст дошёл: второй раз его слать не нужно
    if (got === "noShots") set({ text: "" });
    setState(got);
  };

  if (!d.open) return (
    <div className="feedback">
      <button className="btn" onClick={() => { setState(null); set({ open: true }); }}>{t.feedback.open}</button>
      {state === "ok" && <p role="status">{t.feedback.ok}</p>}
    </div>
  );
  return (
    <form className="feedback" data-over={over || undefined} aria-label={t.feedback.open} onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <h2>{t.feedback.open}</h2>
      <Text value={d.text} disabled={sending} set={(text) => set({ text })} />
      <div className="shots">
        {d.shots.map((s, i) => (
          <span key={i} className="shot">
            <img src={s} alt={t.feedback.shot(i + 1)} />
            <button type="button" disabled={sending} aria-label={t.feedback.removeShot(i + 1)} onClick={() => set({ shots: d.shots.filter((_, j) => j !== i) })}>×</button>
          </span>
        ))}
        {d.shots.length < MAX_SHOTS && (
          <label className="btn">{t.feedback.attach}
            <input type="file" accept="image/*" multiple className="file" disabled={sending} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void attach(files); }} />
          </label>
        )}
        {d.shots.length < MAX_SHOTS && <span className="hint drop">{t.feedback.drop}</span>}
      </div>
      <label htmlFor="contact">{t.feedback.contact}</label>
      <input id="contact" value={d.contact} maxLength={MAX_CONTACT} disabled={sending} placeholder={t.feedback.contactHint} autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => set({ contact: e.target.value })} />
      <p className="hint">{t.feedback.privacy}</p>
      <div className="chips">
        <button className="btn main" disabled={sending || !(d.text.trim() || d.shots.length)}>{sending ? t.feedback.sending : t.feedback.send}</button>
        <button type="button" className="btn" disabled={sending} onClick={() => { setState(null); set({ open: false }); }}>{t.feedback.close}</button>
      </div>
      {state && state !== "sending" && state !== "ok" && <p role="status">{t.feedback.failed[state]}</p>}
    </form>
  );
}

/** Отдельно, потому что высоту можно мерить, только когда поле на странице */
function Text({ value, disabled, set }: { value: string; disabled: boolean; set: (text: string) => void }) {
  const ref = useGrow(value, 320);
  return <textarea ref={ref} rows={4} value={value} maxLength={MAX_LETTER} disabled={disabled} placeholder={t.feedback.text} aria-label={t.feedback.text} onChange={(e) => set(e.target.value)} />;
}
