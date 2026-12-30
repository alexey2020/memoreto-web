import { useState } from "react";
import { NoticeLine } from "./AddBar";
import { useRemove } from "./remove";
import { addNote, editNote, removeNote, setNotice } from "./core/actions";
import { t } from "./core/lang";
import { MAX_NOTE, type Note, type WithId } from "./core/types";
import type { Snapshot } from "./core/store";
import { useAway } from "./away";
import { useEscape } from "./escape";
import { Clamp } from "./Clamp";
import { useGrow } from "./grow";
import { Hint } from "./Hint";
import { NoteField } from "./NoteField";
import { enterKey, touch } from "./keys";
import { Copy } from "./Sync";

/** Заметки: перенести ссылку, код или логи на другое своё устройство. Текст хранится знак в знак */
export function Notes({ s }: { s: Snapshot }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const field = useGrow(text, 240);
  const long = text.length > MAX_NOTE;
  const ready = !!text.trim() && !long;
  const add = () => { if (!ready) return; void addNote(text); setText(""); };
  return (
    <>
      <header className="plain">
        <h1>{t.notes.title}</h1>
        <span className="hint">{s.notes.length ? t.counts.notes(s.notes.length) : t.notes.none}</span>
      </header>
      <form className="add" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <div className="field">
          <textarea ref={field} rows={1} value={text} placeholder={t.notes.placeholder} aria-label={t.notes.placeholder} spellCheck={false} autoCapitalize="off" autoCorrect="off"
            onKeyDown={(e) => enterKey(e, add)}
            onChange={(e) => { setText(e.target.value); if (s.notice) setNotice(null); }} />
          <button className="plus" aria-label={t.common.add} disabled={!ready}>+</button>
        </div>
        {long ? <p className="line error" role="alert"><span className="soft">{t.notes.long(text.length, MAX_NOTE)}</span></p> : <NoticeLine s={s} hint={touch() ? t.notes.hint : t.notes.hintKeys} />}
      </form>
      <Hint s={s} screen="notes" text={t.notes.how} />
      <ul className="notes">
        {s.notes.map((n) => <Row key={n.id} n={n} open={open === n.id} onOpen={() => setOpen(open === n.id ? null : n.id)} />)}
      </ul>
    </>
  );
}

/** Начало заметки: остальное всё равно не поместится в три строки */
const start = (text: string) => text.replace(/^\s*\n/, "").trimEnd().split("\n", 5).join("\n").slice(0, 400);

function Row({ n, open, onOpen: turn }: { n: WithId<Note>; open: boolean; onOpen: () => void }) {
  const [long, setLong] = useState(0);
  const remove = useRemove(() => void removeNote(n));
  const onOpen = () => { setLong(0); turn(); };
  // Слишком длинный текст не сохранён: нажатие мимо его бы потеряло
  useAway(open && !long ? onOpen : null);
  useEscape(open && !long ? onOpen : null);
  return (
    <li className={open ? "task open" : "task"}>
      <div className="row">
        {open ? <span className="blank" aria-hidden="true" onClick={onOpen} /> : <button className="title" aria-expanded={false} onClick={onOpen}><Clamp text={start(n.text)} /></button>}
        <Copy text={n.text} className="link copy" />
        {open && <button className="fold" aria-label={t.card.fold} onClick={onOpen}>⌃</button>}
      </div>
      {open && (
        <div className="card">
          <NoteField text={n.text} label={t.notes.label} code onEnter={() => { if (!long) onOpen(); }} save={(text) => {
            const tooLong = text.length > MAX_NOTE;
            setLong(tooLong ? text.length : 0);
            if (tooLong) return false;
            // Стёрли всё — заметка остаётся прежней: удаляет её только «Удалить»
            if (text.trim()) void editNote(n, text);
          }} />
          {long > 0 && <p className="error" role="alert">{t.notes.long(long, MAX_NOTE)}</p>}
          <div className="ends">{remove.button}</div>
        </div>
      )}
    </li>
  );
}
