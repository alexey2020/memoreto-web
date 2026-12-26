import { useState } from "react";
import { AddBar } from "./AddBar";
import { moveTask, type nowParts } from "./core/actions";
import { isOpen, nextLine, ONCE } from "./core/day";
import { t } from "./core/lang";
import type { Snapshot } from "./core/store";
import { useDrag } from "./drag";
import { Hint } from "./Hint";
import { useStay } from "./stay";
import { Fresh, TaskRow } from "./TaskRow";

export function Backlog({ s, now }: { s: Snapshot; now: ReturnType<typeof nowParts> }) {
  const [cat, setCat] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  /** Как в списке дня: новое дело из «+» раскрыто под полем */
  const [freshId, setFresh] = useState<string | null>(null);
  const fresh = s.tasks.find((x) => x.id === freshId);
  const all = s.tasks.filter((x) => x.rule.backlog && isOpen(x, s.marks));
  const cats = s.cats.filter((c) => all.some((x) => x.cat === c.id));
  const picked = cats.some((c) => c.id === cat) ? cat : null;
  const real = all.filter((x) => x !== fresh && (!picked || x.cat === picked));
  const { list } = useStay(open, { list: real }, real.find((x) => x.id === open), () => s.tasks.find((x) => x.id === open && isOpen(x, s.marks))).lists;
  const grip = useDrag(list.map((x) => x.id), (id, to) => moveTask(list, id, to));
  return (
    <>
      <header className="plain"><h1>{t.backlog.title}</h1><span className="hint">{t.backlog.hint}{all.length > 0 && ` · ${all.length}`}</span></header>
      <AddBar s={s} now={now} day={now.day} backlog cat={picked ?? undefined} onFresh={setFresh} />
      {fresh && <Fresh line={nextLine(fresh, s.marks, now.day, now.min)} s={s} now={now} onFold={() => setFresh(null)} />}
      <Hint s={s} screen="backlog" text={t.backlog.how} />
      {cats.length > 0 && (
        <div className="chips filter" role="group" aria-label={t.backlog.category}>
          <button className={picked ? "chip" : "chip on"} aria-pressed={!picked} onClick={() => setCat(null)}>{t.backlog.all}</button>
          {cats.map((c) => (
            <button key={c.id} className={picked === c.id ? "chip on" : "chip"} aria-pressed={picked === c.id} onClick={() => setCat(c.id)}>
              <i className="dot" style={{ background: c.color }} />{c.name}
            </button>
          ))}
        </div>
      )}
      {!list.length && !fresh && <p className="empty">{t.notes.none}</p>}
      <ul>
        {list.map((task, i) => (
          <TaskRow key={task.id} line={task.rule.backlog ? { task, slot: ONCE, min: null, done: false } : nextLine(task, s.marks, now.day, now.min)} s={s} now={now} open={open === task.id} grip={grip(i)} onOpen={() => { setOpen(open === task.id ? null : task.id); setFresh(null); }} />
        ))}
      </ul>
    </>
  );
}
