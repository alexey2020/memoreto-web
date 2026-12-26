import { useState } from "react";
import { useGrow } from "./grow";
import { addTasks, newId, setNotice, whenText, type nowParts } from "./core/actions";
import { parseTasks, type Parsed } from "./core/parse";
import { fmtDay, weekStart, type Rule } from "./core/schedule";
import { t } from "./core/lang";
import { addKey } from "./keys";
import { getSnapshot, type Notice, type Snapshot } from "./core/store";

/** Строка под полем всегда одной высоты: что получится, а пока ничего не пишут — подсказка или сообщение */
export function NoticeLine({ s, hint }: { s: Snapshot; hint: string }) {
  if (!s.notice || s.notice.where) return <p className="line hint">{hint}</p>;
  return <p className="line" role="status"><span className="cut">{s.notice.text}</span><Undo notice={s.notice} /></p>;
}
export const Undo = ({ notice }: { notice: Notice }) => notice.undo && <button type="button" className="link undo" onClick={notice.undo}>{t.common.undo}</button>;

/** То же в настройках, под списком, из которого удалили */
export const Told = ({ notice }: { notice: Notice }) => <p className="line" role="status"><span className="cut">{notice.text}</span><Undo notice={notice} /></p>;

/** goal — шаг к этой цели: без срока в тексте он встаёт на неделю. block — поле внутри своего блока дня: дело встаёт в него. onFresh — раскрыть карточку этого нового дела; null — свернуть: человек пишет следующее. onAdded — дела добавлены без раскрытия карточки */
export function AddBar({ s, now, day, backlog, cat, goal, block, onFresh, onAdded }: { s: Snapshot; now: ReturnType<typeof nowParts>; day: number; backlog?: boolean; cat?: string; goal?: string; block?: string; onFresh: (id: string | null) => void; onAdded?: (ids: string[]) => void }) {
  const [text, setText] = useState("");
  /** Что добавили только что: новое дело бывает ниже экрана или на другом дне. Видно, пока не пишут следующее и ничего больше не сделали */
  const [last, setAdded] = useState<{ count: number; title: string; when: string; notice: Notice | null } | null>(null);
  const added = last?.notice && last.notice === s.notice ? last : null;
  // До шести строк
  const field = useGrow(text, 168);
  /** Авторазбор выключен — всё вписанное становится названием одного дела; переносы, как и в карточке, — пробелы */
  const list: Parsed[] = !text.trim() ? [] : s.autoParse ? parseTasks(text, goal || backlog ? now : { ...now, open: day }) : [{ title: text.trim().replace(/\s*\n\s*/g, " "), rule: null }];
  const p = list[0];
  const many = list.length > 1;

  // Срок в тексте не нашёлся — дело встаёт на открытый день; в бэклоге — в бэклог, шаг к цели — на неделю
  const usual: Rule = goal ? { type: "once", date: fmtDay(weekStart(now.day)), week: true }
    : backlog ? { type: "once", backlog: true }
    : { type: "once", date: fmtDay(day), allDay: true };
  /** Срок по умолчанию; «до отметки» без срока — с переносом, если дело встаёт на день */
  const fill = (x: Parsed): Rule => x.rule ?? (x.carry && !goal && !backlog ? { ...usual, carry: true } : usual);
  const shown = list.map((x) => ({ title: x.title, rule: fill(x), end: x.end }));

  /** Enter добавляет сразу, «+» ещё и раскрывает карточку дела */
  const add = (unfold = false) => {
    const ready = list.filter((x) => x.title);
    if (!ready.length) return;
    const id = newId();
    const before = new Set(getSnapshot().tasks.map((x) => x.id));
    void addTasks(ready.map((x) => ({ title: x.title, rule: fill(x), ...(x.end && { end: x.end }) })), cat, id, goal, block);
    setText("");
    if (!unfold || ready.length > 1) {
      const { notice } = getSnapshot();
      setAdded(ready.length > 1 ? { notice, count: ready.length, title: summary(), when: "" } : { notice, count: 1, title: ready[0].title, when: whenText(fill(ready[0]), now.day, ready[0].end) });
      onAdded?.(getSnapshot().tasks.flatMap((x) => (before.has(x.id) ? [] : [x.id])));
      return;
    }
    onFresh(id);
    // Клавиатура телефона закрыла бы карточку
    (document.activeElement as HTMLElement | null)?.blur();
  };
  /** Срок у всех один — называем его и дела, разный — дела со сроками */
  const summary = () => {
    const when = shown.map((x) => whenText(x.rule, now.day, x.end));
    return new Set(when).size === 1 ? `${when[0]}: ${shown.map((x) => x.title).join(", ")}` : shown.map((x, i) => `${x.title} (${when[i]})`).join(", ");
  };
  return (
    <form className="add" onSubmit={(e) => { e.preventDefault(); add(); }}>
      <div className="field">
        <textarea
          ref={field}
          value={text}
          rows={1}
          autoFocus={!!block}
          onChange={(e) => { setText(e.target.value); setAdded(null); onFresh(null); if (s.notice) setNotice(null); }}
          onKeyDown={(e) => {
            const key = addKey({ key: e.key, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, isComposing: e.nativeEvent.isComposing });
            if (!key) return;
            e.preventDefault();
            // Так перенос попадает в историю правки, и Ctrl+Z его отменяет
            if (key === "line") document.execCommand("insertText", false, "\n");
            else add(key === "open");
          }}
          placeholder={goal ? "" : backlog ? t.add.backlog : s.autoParse ? t.add.day : t.add.plain}
          aria-label={goal ? t.goals.week : t.add.label}
          enterKeyHint="done"
          autoComplete="off"
          maxLength={8000}
        />
        <button type="button" className="plus" aria-label={many ? t.common.add : t.add.plus} disabled={!p?.title} onClick={() => add(true)}>+</button>
      </div>
      {!text.trim() && added ? (
        <div className="line added" role="status">
          {added.count > 1 ? <span className="two"><i>✓ {t.add.added}:</i> <b>{t.counts.tasks(added.count)}</b> — {added.title}</span>
            : <><span className="cut"><i>✓ {t.add.added}:</i> <b>{added.title}</b></span><span className="cut">— {added.when}</span></>}
          <Undo notice={added.notice!} />
        </div>
      ) : !text.trim() ? <NoticeLine s={s} hint="" />
        : !p?.title ? <p className="line hint">{t.add.noTitle}</p>
        : (
          <div className="line">
            {many ? <span className="two"><b>{t.counts.tasks(list.length)}</b> — {summary()}</span>
              : <span className="cut"><b>{p.title}</b> — {whenText(shown[0].rule, now.day, shown[0].end)}</span>}
          </div>
        )}
    </form>
  );
}
