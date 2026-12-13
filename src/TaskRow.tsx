import { useGrow } from "./grow";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { clock, snooze, unsnooze, editTask, onDay, removeTask, saveCategory, schedule, toggle, whenText, newId, type nowParts } from "./core/actions";
import { COLORS } from "./core/colors";
import type { Line } from "./core/day";
import { ESTIMATES, fmtEstimate } from "./core/estimate";
import { t } from "./core/lang";
import { dayParts, fmtDay, fmtMinutes, parseDate, weekStart, type Rule } from "./core/schedule";
import { snoozeKey } from "./core/wake";
import { dateText } from "./core/words";
import { getSnapshot, type Snapshot } from "./core/store";
import type { Task, WithId } from "./core/types";
import type { Grip } from "./drag";

type Now = ReturnType<typeof nowParts>;

function late(line: Line, today: number): string {
  if (line.since === undefined) return "";
  if (line.task.rule.week) return weekStart(today) - line.since === 7 ? t.card.lastWeek : t.card.sinceWeek(dateText(line.since));
  return t.card.since(dateText(line.since), today - line.since);
}

export function TaskRow({ line, s, now, open, grip, onOpen }: { line: Line; s: Snapshot; now: Now; open: boolean; grip?: Grip; onOpen: () => void }) {
  const { task } = line;
  const color = s.cats.find((c) => c.id === task.cat)?.color;
  const until = line.done ? undefined : s.snoozes.get(snoozeKey(task.id, line.slot))?.until;
  const waiting = until !== undefined && until > Date.now() ? until : undefined;
  const extra = [task.est ? fmtEstimate(task.est) : "", late(line, now.day), waiting && t.card.snoozed(clock(waiting))].filter(Boolean).join(" · ");
  return (
    <li className={`task${line.done ? " done" : ""}${open ? " open" : ""}`}>
      <div className="row">
        <button className="check" role="checkbox" aria-checked={line.done} aria-label={t.card.done(task.title)} onClick={() => void toggle(line)}>
          <span style={color ? { borderColor: color } : undefined}>{line.done ? "✓" : ""}</span>
        </button>
        {open ? (
          <>
            <Title key={task.id} task={task} />
            {/* Пустое место справа от названия. Для клавиатуры и чтения с экрана есть стрелка */}
            <span className="blank" aria-hidden="true" onClick={onOpen} />
            <button className="star" aria-label={t.card.star} aria-pressed={!!task.star} onClick={() => void editTask(task, { star: !task.star || undefined })}><Star /></button>
            <button className="fold" aria-label={t.card.fold} onClick={onOpen}>⌃</button>
          </>
        ) : (
          <>
            <button className={grip ? "title pull" : "title"} aria-expanded={false} onClick={onOpen} {...grip?.row}>
              {line.min !== null && <time>{fmtMinutes(line.min)}</time>}
              <span>{task.star && <Star label={t.card.star} />}{task.title}{extra && <small> · {extra}</small>}</span>
            </button>
            {grip && (
              <button className="grip" {...(grip.handle.onKeyDown ? { "aria-label": t.card.move(task.title), "aria-description": t.card.moveHow } : { "aria-hidden": true, tabIndex: -1 })} {...grip.handle}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5.5h11M2.5 10.5h11" /></svg>
              </button>
            )}
          </>
        )}
      </div>
      {open && <Card key={task.id} line={line} waiting={waiting} s={s} now={now} onFold={onOpen} />}
    </li>
  );
}

const Star = ({ label }: { label?: string }) => (
  <svg className="sign" viewBox="0 0 16 16" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
    <path d="M8 1.6l1.95 4.1 4.45.6-3.25 3.1.8 4.45L8 11.7l-3.95 2.15.8-4.45L1.6 6.3l4.45-.6z" />
  </svg>
);

/** Карточка только что добавленного дела: стоит под полем, даже если дело на другом дне */
export const Fresh = ({ line, s, now, onFold }: { line: Line; s: Snapshot; now: Now; onFold: () => void }) => (
  <ul className="fresh"><TaskRow key={line.task.id} line={line} s={s} now={now} open onOpen={onFold} /></ul>
);

/** Название правится там же, где написано. Поле шириной с текст: его меряет невидимая копия (.fits в styles.css) */
function Title({ task }: { task: WithId<Task> }) {
  const [title, setTitle] = useState(task.title);
  return (
    <span className="fits" data-text={title}><input className="name" size={1} aria-label={t.card.name} value={title} maxLength={300} enterKeyHint="done"
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      onChange={(e) => { setTitle(e.target.value); if (e.target.value.trim()) void editTask(task, { title: e.target.value.trim() }); }} /></span>
  );
}

const Chip = ({ on, children, ...rest }: { on?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" className={on ? "chip on" : "chip"} aria-pressed={!!on} {...rest}>{children}</button>
);

/** Пункт меню «Новая категория»; номера категорий такими не бывают */
const NEW = "new";

function Card({ line, waiting, s, now, onFold }: { line: Line; waiting?: number; s: Snapshot; now: Now; onFold: () => void }) {
  const { task } = line;
  const r = task.rule;
  const once = r.type === "once";
  const [note, setNote] = useState(task.note ?? "");
  const noteField = useGrow(note);
  const [newCat, setNewCat] = useState<string | null>(null);
  const date = once && !r.week && !r.backlog ? parseDate(r.date) : null;
  const move = (rule: Rule) => void schedule(task, rule);
  /** Перенос одной кнопкой: дело уходит на новое место, карточка закрывается */
  const send = (to: (r: Rule) => Rule) => {
    // Закрываясь, карточка сохраняет недописанное время: сначала даём ей это сделать, потом берём свежую запись
    flushSync(onFold);
    const fresh = getSnapshot().tasks.find((x) => x.id === task.id);
    if (fresh) {
      const rule = to(fresh.rule);
      const place = (x: Rule) => (x.backlog ? "backlog" : `${x.date}${x.week ? " week" : ""}`);
      if (place(rule) !== place(fresh.rule)) void schedule(fresh, rule);
    }
  };

  return (
    <div className="card">
      {/* У дела без времени откладывать нечего; отложенное раньше можно отменить */}
      {s.bell && !line.done && (line.min !== null || waiting !== undefined) && !r.week && !r.backlog && (parseDate(line.slot.slice(0, 10)) ?? parseDate(r.date) ?? now.day) <= now.day && (
        <div className="chips" role="group" aria-label={t.card.snooze}>
          <span className="label">{t.card.snooze}</span>
          {line.min !== null && <Chip onClick={() => void snooze(line, 15)}>{t.card.min15}</Chip>}
          {line.min !== null && <Chip onClick={() => void snooze(line, 60)}>{t.card.hour1}</Chip>}
          {waiting !== undefined && <Chip on aria-label={t.card.dontRemind(clock(waiting))} onClick={() => void unsnooze(line)}>{t.card.until(clock(waiting))}</Chip>}
        </div>
      )}
      {once && (
        <div className="chips even" role="group" aria-label={t.card.when}>
          <Chip on={date === now.day} onClick={() => send((x) => onDay(x, now.day))}>{t.choice.today}</Chip>
          <Chip on={date === now.day + 1} onClick={() => send((x) => onDay(x, now.day + 1))}>{t.choice.tomorrow}</Chip>
          <Chip on={!!r.week} onClick={() => send(() => ({ type: "once", date: fmtDay(weekStart(now.day)), week: true }))}>{t.choice.week}</Chip>
          <Chip on={!!r.backlog} onClick={() => send(() => ({ type: "once", backlog: true }))}>{t.choice.backlog}</Chip>
        </div>
      )}
      <When task={task} now={now} move={move} />

      <div className="chips even" role="group" aria-label={t.card.estimate}>
        {ESTIMATES.map((m) => (
          <Chip key={m} on={task.est === m} title={m ? undefined : t.card.zero} onClick={() => void editTask(task, { est: task.est === m ? null : m })}>{fmtEstimate(m)}</Chip>
        ))}
      </div>

      <div className="pick">
        <i className="dot" style={{ background: s.cats.find((c) => c.id === task.cat)?.color ?? "var(--line)" }} />
        {newCat === null ? (
          <select aria-label={t.card.category} value={s.cats.some((c) => c.id === task.cat) ? task.cat : ""} onChange={(e) => {
            if (e.target.value === NEW) setNewCat("");
            else void editTask(task, { cat: e.target.value || undefined });
          }}>
            <option value="">{t.card.noCat}</option>
            {s.cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            <option value={NEW}>{t.card.addCat}</option>
          </select>
        ) : (
          <form className="inline" onSubmit={(e) => {
            e.preventDefault();
            const name = newCat.trim();
            if (name) {
              const id = newId();
              void saveCategory(id, name, COLORS[s.cats.length % COLORS.length]);
              void editTask(task, { cat: id });
            }
            setNewCat(null);
          }}>
            <input autoFocus aria-label={t.card.newCat} placeholder={t.card.name} value={newCat} maxLength={40} onChange={(e) => setNewCat(e.target.value)} />
            <button className="chip on">{t.card.ok}</button>
          </form>
        )}
      </div>

      <textarea ref={noteField} aria-label={t.card.note} placeholder={t.card.note} rows={1} value={note} maxLength={4000}
        onChange={(e) => { setNote(e.target.value); void editTask(task, { note: e.target.value.trim() || undefined }); }} />

      <div className="ends">
        <button className="link danger" onClick={() => void removeTask(task)}>{t.card.remove}</button>
      </div>
    </div>
  );
}

type Repeat = "once" | "daily" | "days" | "weekly" | "monthly";

/** Дата, время и повтор. Меняется сразу, отдельной кнопки «Сохранить» нет. */
function When({ task, now, move }: { task: WithId<Task>; now: Now; move: (r: Rule) => void }) {
  const r = task.rule;
  const free = !!(r.week || r.backlog);
  const kind: Repeat = r.type === "daily" && (r.every ?? 1) > 1 ? "days" : r.type;
  const startDay = parseDate(r.date) ?? now.day;
  /** Общая часть правила: время и «до отметки» */
  const base = (): Partial<Rule> => ({ ...(r.times?.length ? { times: r.times } : { allDay: true }), ...(r.carry && { carry: true }) });

  const setRepeat = (k: Repeat) => {
    const day = free ? now.day : startDay;
    if (k === "once") move({ type: "once", date: fmtDay(Math.max(day, now.day)), ...base() });
    else if (k === "daily") move({ type: "daily", every: 1, ...base() });
    else if (k === "days") move({ type: "daily", every: 2, start: fmtDay(now.day), ...base() });
    else if (k === "weekly") move({ type: "weekly", days: [dayParts(day).wd], ...base() });
    else move({ type: "monthly", days: [dayParts(day).d], ...base() });
  };
  const setTimes = (times: string[]) => {
    const { allDay: _a, times: _t, interval: _i, week: _w, backlog: _b, ...rest } = r;
    const sorted = [...new Set(times)].sort();
    move({ ...rest, ...(free && { date: fmtDay(now.day) }), ...(sorted.length ? { times: sorted } : { allDay: true }) });
  };
  const times = r.times ?? [];

  return (
    <div className="when">
      <select aria-label={t.card.repeat} value={kind} onChange={(e) => setRepeat(e.target.value as Repeat)}>
        <option value="once">{t.card.once}</option>
        <option value="daily">{t.card.daily}</option>
        <option value="days">{t.card.days}</option>
        <option value="weekly">{t.card.weekly}</option>
        <option value="monthly">{t.card.monthly}</option>
      </select>
      {kind === "once" && (
        <input type="date" aria-label={t.card.date} value={free ? "" : r.date} onChange={(e) => {
          const d = parseDate(e.target.value);
          if (d !== null && dayParts(d).y >= 2020) move({ ...onDay(r, d) });
        }} />
      )}
      {kind === "days" && <label>{t.card.every[0]}<Num value={r.every!} min={2} max={365} label={t.card.everyLabel} onDone={(n) => move({ ...r, every: n })} />{t.card.every[1]}</label>}
      {kind === "monthly" && (r.days?.length === 1 && r.days[0] > 0
        ? <label>{t.card.monthDay[0]}<Num value={r.days[0]} min={1} max={31} label={t.card.monthDayLabel} onDone={(n) => move({ ...r, days: [n] })} />{t.card.monthDay[1]}</label>
        : <span className="hint">{whenText(r, now.day)}</span>)}
      {times.map((time, i) => (
        <TimeInput key={`${i}:${time}`} value={time} onDone={(v) => setTimes(v ? times.map((x, j) => (j === i ? v : x)) : times.filter((_, j) => j !== i))} />
      ))}
      <TimeInput key={`new:${times.length}`} value="" adding={times.length > 0} onDone={(v) => v && setTimes([...times, v])} />
      {kind === "weekly" && (
        <div className="chips even" role="group" aria-label={t.card.weekdays}>
          {t.date.wdShort.map((name, i) => {
            const on = !!r.days?.includes(i + 1);
            return <Chip key={name} on={on} onClick={() => {
              const days = on ? r.days!.filter((d) => d !== i + 1) : [...(r.days ?? []), i + 1].sort();
              if (days.length) move({ ...r, days });
            }}>{name}</Chip>;
          })}
        </div>
      )}
      {!free && !r.allDay && (
        <label className="carry">
          <input type="checkbox" checked={!!task.nag} onChange={(e) => void editTask(task, { nag: e.target.checked || undefined })} /> {t.card.nag}
        </label>
      )}
      {!free && (
        <label className="carry">
          <input type="checkbox" checked={!!r.carry} onChange={(e) => move({ ...r, carry: e.target.checked || undefined })} /> {t.card.carry}
        </label>
      )}
    </div>
  );
}

/** Сохраняет, когда ввод закончен: пока крутят колесо времени, дело не прыгает по списку */
function useDraft<T>(value: T, commit: (v: T) => void) {
  const [draft, setDraft] = useState(value);
  const last = useRef({ draft, value, commit });
  last.current = { draft, value, commit };
  const flush = () => { const l = last.current; if (l.draft !== l.value) { l.value = l.draft; l.commit(l.draft); } };
  useEffect(() => () => flush(), []);
  return [draft, setDraft, flush] as const;
}

function TimeInput({ value, adding, onDone }: { value: string; adding?: boolean; onDone: (v: string) => void }) {
  const [v, setV, flush] = useDraft(value, onDone);
  const [shown, setShown] = useState(!adding);
  if (!shown) return <button type="button" className="chip" aria-label={t.card.moreTime} onClick={() => setShown(true)}>{t.card.addTime}</button>;
  return (
    <span className="time">
      <input type="time" aria-label={t.card.time} value={v} onChange={(e) => setV(e.target.value)} onBlur={flush} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      {value && <button type="button" className="x" aria-label={t.card.removeTime(value)} onClick={() => onDone("")}>×</button>}
    </span>
  );
}

function Num({ value, min, max, label, onDone }: { value: number; min: number; max: number; label: string; onDone: (n: number) => void }) {
  const [v, setV, flush] = useDraft(String(value), (x) => { const n = Math.round(Number(x)); if (n >= min && n <= max) onDone(n); else setV(String(value)); });
  return <input type="number" inputMode="numeric" className="num" aria-label={label} min={min} max={max} value={v} onChange={(e) => setV(e.target.value)} onBlur={flush} />;
}
