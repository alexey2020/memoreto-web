import { useEffect, useRef, useState } from "react";
import { Clamp } from "./Clamp";
import { NoteField } from "./NoteField";
import { takeWanted } from "./FocusGoals";
import { AddBar, NoticeLine } from "./AddBar";
import { addGoal, carryGoal, dayName, editGoal, focusFull, focusGoal, keepFocus, moveGoal, newId, reachGoal, removeGoal, setNotice, TZ, type nowParts } from "./core/actions";
import { firstYear, focusQuarter, IN_FOCUS, inFocus, PER_YEAR, progress, quarterEnd, type Progress, type Step } from "./core/goals";
import { t } from "./core/lang";
import { dayParts, fmtMinutes } from "./core/schedule";
import { dateText, weekRange } from "./core/words";
import type { Snapshot } from "./core/store";
import type { Goal, WithId } from "./core/types";
import { useAway } from "./away";
import { useEscape } from "./escape";
import { useDrag, type Grip } from "./drag";
import { useGrow } from "./grow";
import { useRemove } from "./remove";
import { Hint } from "./Hint";
import { useStay } from "./stay";
import { Chip, GripButton, TaskRow, Title, toTitleEnd } from "./TaskRow";

type Now = ReturnType<typeof nowParts>;

/** «завтра в 07:30», «на этой неделе», «в бэклоге» */
function stepWhen({ line, day }: Step, today: number): string {
  if (day === null) return t.when.backlog;
  if (line.task.rule.week) return day <= today ? t.when.thisWeek : t.when.week(weekRange(day));
  const name = dayName(day, today);
  return line.min === null ? name : t.date.at(name, fmtMinutes(line.min));
}

export function Goals({ s, now }: { s: Snapshot; now: Now }) {
  const thisYear = dayParts(now.day).y;
  // Пришли с экрана «Дела» нажатием на цель — сразу её год и она раскрыта
  const [wanted] = useState(takeWanted);
  const [year, setYear] = useState(() => s.goals.find((g) => g.id === wanted)?.year ?? firstYear(s.goals, now.day));
  const [text, setText] = useState("");
  const [open, setOpen] = useState<string | null>(wanted);
  const goals = s.goals.filter((g) => g.year === year);
  const past = year < thisYear;
  const focus = past ? [] : goals.filter(inFocus);
  const rest = goals.filter((g) => !g.done && !focus.includes(g));
  const reached = goals.filter((g) => g.done);
  const quarter = focusQuarter(year, now.day);
  const years = s.goals.map((g) => g.year);
  const turn = (by: number) => { setYear(year + by); setOpen(null); };

  /** Enter добавляет, «+» ещё и раскрывает карточку */
  const add = (unfold = false) => {
    const title = text.trim();
    if (!title) return;
    const id = newId();
    void addGoal(title, year, id);
    setText("");
    setOpen(unfold ? id : null);
    if (unfold) (document.activeElement as HTMLElement | null)?.blur();
  };
  const list = (items: WithId<Goal>[]) => <List items={items} s={s} now={now} open={open} setOpen={setOpen} />;

  return (
    <>
      <header>
        <button className="arrow" aria-label={t.goals.prev} disabled={year <= Math.min(thisYear, ...years)} onClick={() => turn(-1)}>‹</button>
        <div className="day">
          <h1>{t.goals.title(year)}</h1>
          {!past && goals.length > 0 && <span className="hint">{t.goals.inFocus(focus.length, IN_FOCUS)}</span>}
        </div>
        <button className="arrow" aria-label={t.goals.next} disabled={year >= Math.max(thisYear + 1, ...years)} onClick={() => turn(1)}>›</button>
      </header>
      <form className="add" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <div className="field">
          <input value={text} onChange={(e) => { setText(e.target.value); setOpen(null); if (s.notice) setNotice(null); }} placeholder={t.goals.placeholder} aria-label={t.goals.label} enterKeyHint="done" autoComplete="off" maxLength={300} />
          <button type="button" className="plus" aria-label={t.add.plus} disabled={!text.trim()} onClick={() => add(true)}>+</button>
        </div>
        {/* У раскрытой цели своё поле, и итог действия виден под ним */}
        <NoticeLine s={goals.some((g) => g.id === open && !g.done) ? { ...s, notice: null } : s} hint={goals.length >= PER_YEAR ? t.goals.many(goals.length) : t.goals.example} />
      </form>
      <Hint s={s} screen="goals" text={t.goals.how}>
        <h3>{t.goals.smart}</h3>
        <ul className="smart">{t.goals.smartText.map(([word, what]) => <li key={word}><b>{word}</b><br />{what}</li>)}</ul>
        <p>{t.goals.smartExample}</p>
        <p className="hint">{t.goals.smartBy} <a href={t.goals.smartUrl} target="_blank" rel="noopener noreferrer">{t.goals.smartMore}</a></p>
      </Hint>
      {!goals.length && <p className="empty">{t.notes.none}</p>}
      {!past && rest.length + focus.length > 0 && (
        <section>
          <h2>{t.goals.focusUntil(dateText(quarterEnd(quarter)))}</h2>
          {!focus.length && <p className="hint">{t.goals.choose}</p>}
          {focus.some((g) => g.focus! < quarter) && <p className="again"><span>{t.goals.again}</span><button className="chip on" onClick={() => void keepFocus(year)}>{t.goals.keep}</button></p>}
          {list(focus)}
        </section>
      )}
      {rest.length > 0 && <section><h2>{t.goals.rest}</h2>{list(rest)}</section>}
      {reached.length > 0 && <section><h2>{t.goals.reached}</h2>{list(reached)}</section>}
    </>
  );
}

function List({ items, s, now, open, setOpen }: { items: WithId<Goal>[]; s: Snapshot; now: Now; open: string | null; setOpen: (id: string | null) => void }) {
  const grip = useDrag(items.map((g) => g.id), (id, to) => moveGoal(items, id, to));
  return <ul>{items.map((g, i) => <Row key={g.id} goal={g} s={s} now={now} open={open === g.id} grip={grip(i)} onOpen={() => setOpen(open === g.id ? null : g.id)} />)}</ul>;
}

function Row({ goal, s, now, open, grip, onOpen }: { goal: WithId<Goal>; s: Snapshot; now: Now; open: boolean; grip?: Grip; onOpen: () => void }) {
  const p = progress(goal.id, s.tasks, s.marks, now.day, TZ);
  const row = useRef<HTMLLIElement>(null);
  useAway(open ? onOpen : null);
  useEscape(open ? onOpen : null);
  // Сменили состояние — раскрытая цель переехала в другой раздел: не теряем её из виду
  useEffect(() => { if (open) row.current!.scrollIntoView({ block: "nearest" }); }, [open]);
  const next = p.next.find((x) => x.day !== null);
  const steps = p.last !== null && t.goals.steps(p.done, dayName(p.last, now.day));
  return (
    <li ref={row} className={`task goal${goal.done ? " reached" : inFocus(goal) ? " focused" : ""}${open ? " open" : ""}`}>
      <div className="row">
        {open ? (
          <>
            <Title value={goal.title} label={t.card.name} save={(title) => void editGoal(goal.id, { title })} onFold={onOpen} />
            <span className="blank" aria-hidden="true" onMouseDown={(e) => e.preventDefault()} onClick={toTitleEnd} />
            <button className="fold" aria-label={t.card.fold} onClick={onOpen}>⌃</button>
          </>
        ) : (
          <>
            <button className={grip ? "title pull" : "title"} aria-expanded={false} onClick={onOpen} {...grip?.row}>
              <span>{goal.done && "✓ "}{goal.title}</span>
              {inFocus(goal) && next && <small className="next">{t.goals.step(next.line.task.title, stepWhen(next, now.day))}</small>}
              {inFocus(goal) && goal.year === dayParts(now.day).y && p.idle && <small className="ask">{t.goals.ask}</small>}
              {steps && <small>{steps}</small>}
              {goal.note && <Clamp className="peek" text={goal.note.trimEnd()} />}
            </button>
            {grip && <GripButton grip={grip} label={t.goals.move(goal.title)} />}
          </>
        )}
      </div>
      {open && <Card goal={goal} p={p} steps={steps || ""} s={s} now={now} onFold={onOpen} />}
    </li>
  );
}

function Card({ goal, p, steps, s, now, onFold }: { goal: WithId<Goal>; p: Progress; steps: string; s: Snapshot; now: Now; onFold: () => void }) {
  const [proof, setProof] = useState(goal.proof ?? "");
  const field = useGrow(proof);
  const [step, setStep] = useState<string | null>(null);
  // Шаг переехал на другой день или к другой цели — раскрытый стоит на месте
  const { steps: ahead } = useStay(step, { steps: p.next }, p.next.find((x) => x.line.task.id === step), () => {
    const task = s.tasks.find((x) => x.id === step);
    return task && progress(goal.id, [{ ...task, goal: goal.id }], s.marks, now.day, TZ).next[0];
  }).lists;
  const [tight, setTight] = useState(false);
  const remove = useRemove(() => { onFold(); void removeGoal(goal); });
  const { y, m } = dayParts(now.day);
  const past = goal.year < y;
  // Перенести предлагаем, когда год кончается или кончился
  const to = Math.max(goal.year + 1, y);
  const carry = !goal.done && (past || (goal.year === y && m >= 10));
  return (
    <div className="card">
      <div className="chips" role="group" aria-label={t.goals.state}>
        {!past && <Chip on={inFocus(goal)} onClick={() => { if (inFocus(goal)) return; if (focusFull(goal.year)) return setTight(true); void focusGoal(goal.id, true); }}>{t.goals.focus}</Chip>}
        <Chip on={!goal.done && (past || !inFocus(goal))} onClick={() => { setTight(false); void focusGoal(goal.id, false); }}>{t.goals.later}</Chip>
        <Chip on={!!goal.done} onClick={() => { if (goal.done) return; onFold(); void reachGoal(goal.id); }}>{t.goals.done}</Chip>
        {carry && <Chip onClick={() => { onFold(); void carryGoal(goal.id, to); }}>{t.goals.carry(to)}</Chip>}
      </div>
      {tight && focusFull(goal.year) && !inFocus(goal) && <p className="hint" role="status">{t.goals.focusFull}</p>}
      <label>{t.goals.proof}
        <textarea ref={field} rows={1} value={proof} maxLength={1000} onChange={(e) => { setProof(e.target.value); void editGoal(goal.id, { proof: e.target.value.trim() || undefined }); }} />
      </label>
      <NoteField text={goal.note ?? ""} label={t.card.note} max={4000} save={(x) => void editGoal(goal.id, { note: x.trim() || undefined })} onEnter={onFold} />
      {!goal.done && <div><span className="hint">{t.goals.week}</span><AddBar s={s} now={now} day={now.day} goal={goal.id} onFresh={setStep} /></div>}
      {ahead.length > 0 && (
        <div>
          <span className="hint">{t.goals.ahead}</span>
          <ul className="steps">
            {ahead.map((x) => <TaskRow key={x.line.task.id} line={x.line} when={stepWhen(x, now.day)} s={s} now={now} open={step === x.line.task.id} onOpen={() => setStep(step === x.line.task.id ? null : x.line.task.id)} />)}
          </ul>
        </div>
      )}
      <div className="ends">{remove.button}<span className="hint">{steps}</span></div>
    </div>
  );
}
