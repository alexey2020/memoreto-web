import { Clamp } from "./Clamp";
import { ClockInput } from "./ClockInput";
import { useClosing } from "./closing";
import { useGrow } from "./grow";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { begin, clock, snooze, unbegin, unsnooze, editTask, moveSlot, onDay, removeNext, removeOne, removeTask, saveCategory, schedule, setEvent, setRepeat, slotText, toggle, whenText, newId, TZ, type nowParts, type Repeat } from "./core/actions";
import { pastText, useAway } from "./away";
import { useEscape } from "./escape";
import { COLORS } from "./core/colors";
import { isEvent, signs, span, working, type Line } from "./core/day";
import { fmtEstimate, nextEstimate } from "./core/estimate";
import { inFocus } from "./core/goals";
import { t } from "./core/lang";
import { firstDay } from "./core/parse";
import { dayParts, fmtDay, fmtMinutes, matchesDay, parseDate, weekStart, type Rule } from "./core/schedule";
import { snoozeKey } from "./core/wake";
import { dateText, shortDate } from "./core/words";
import { getSnapshot, type Snapshot } from "./core/store";
import type { Task, WithId } from "./core/types";
import type { Grip } from "./drag";
import { NoteField } from "./NoteField";
import { useRemove } from "./remove";
import { useTip } from "./tip";
import { useDraft } from "./useDraft";

type Now = ReturnType<typeof nowParts>;

function late(line: Line, today: number): string {
  if (line.since === undefined) return "";
  if (line.task.rule.week) return weekStart(today) - line.since === 7 ? t.card.lastWeek : t.card.sinceWeek(dateText(line.since));
  // Сегодняшний раз перенесли на завтра: ещё не просрочен
  return line.since >= today ? t.card.movedFrom(dateText(line.since)) : t.card.since(dateText(line.since), today - line.since);
}

/** when — строка стоит среди шагов цели: вместо времени пишем, когда шаг, а саму цель не называем */
/** inWait — строка в блоке «Жду»: слово «жду» рядом с названием уже ни к чему */
export function TaskRow({ line, when, s, now, open: opened, grip, inWait, onOpen }: { line: Line; when?: string; s: Snapshot; now: Now; open: boolean; grip?: Grip; inWait?: boolean; onOpen: () => void }) {
  const { task } = line;
  const color = s.cats.find((c) => c.id === task.cat)?.color;
  const event = isEvent(task);
  const until = line.done || event ? undefined : s.snoozes.get(snoozeKey(task.id, line.slot))?.until;
  const waiting = until !== undefined && until > Date.now() ? until : undefined;
  // Отметили сделанным — карточка сразу становится строкой, а закрытой считается, когда строка сложилась: до этого отметку можно снять, и карточка вернётся
  const [row, closing, close] = useClosing(line, () => { if (opened) onOpen(); });
  const open = opened && !closing;
  // Шаг сворачивается вместе со своей целью
  useAway(open && when === undefined ? onOpen : null);
  useEscape(open ? onOpen : null);
  const done = line.done || closing;
  const work = done ? undefined : working(task, line.slot, Date.now(), TZ);
  // Первое нажатие — начали, второе — сделали. «Жду» начинать нечего: сразу сделано
  const press = () => (line.done ? void toggle(line) : closing || work || task.est === 0 ? close() : void begin(line));
  const { again, onward, stays } = signs(task.rule, done || event, now.day);
  const goal = !event && when === undefined && s.goals.find((g) => g.id === task.goal)?.title;
  const extra = event ? "" : [when, work ? "" : task.est ? fmtEstimate(task.est) : task.est === 0 && !inWait ? t.card.wait : "", late(line, now.day), waiting && t.card.snoozed(clock(waiting))].filter(Boolean).join(" · ");
  return (
    <li ref={row} className={`task${task.est === 0 && !event ? " wait" : ""}${done ? " done" : ""}${closing ? " closing" : ""}${open ? " open" : ""}`}>
      <div className="row">
        {event ? <span className="check"><i className="dot" style={color ? { background: color } : undefined} /></span> : <button className="check" role="checkbox" aria-checked={work ? "mixed" : done} aria-label={done || work || task.est === 0 ? t.card.done(task.title) : t.card.begin(task.title)} onClick={press}>
          <span style={color ? { borderColor: color } : undefined}>{done ? "✓" : work && <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 0a6 6 0 0 1 0 12z" style={color ? { fill: color } : undefined} /></svg>}</span>
        </button>}
        {open ? (
          <>
            <Title key={task.id} value={task.title} label={t.card.name} save={(title) => void editTask(task, { title })} onFold={onOpen} />
            {/* Пустое место справа от названия — тоже правка названия. Свернуть — стрелкой */}
            <span className="blank" aria-hidden="true" onMouseDown={(e) => e.preventDefault()} onClick={toTitleEnd} />
            <button className="star" aria-label={t.card.star} aria-pressed={!!task.star} onClick={() => void editTask(task, { star: !task.star || undefined })}><Star /></button>
            <button className="fold" aria-label={t.card.fold} onClick={onOpen}>⌃</button>
          </>
        ) : (
          <>
            <button className={grip ? "title pull" : "title"} aria-expanded={false} onClick={onOpen} {...grip?.row}>
              {line.min !== null && when === undefined && <time>{span(task, line.min)}</time>}
              <span>{task.star && <Star label={t.card.star} />}{task.title}{again && <Again label={t.card.again} />}{onward && <Onward label={t.card.onward} />}{stays && <Stays label={t.card.stays} />}{work && <small className="work"> · {work.until ? t.estimate.until(clock(work.until)) : t.card.inWork}</small>}{extra && <small> · {extra}</small>}{goal && <small className="to">{t.card.goalIs(goal)}</small>}{task.note && <Clamp className="peek" text={task.note.trimEnd()} />}</span>
            </button>
            {grip && <GripButton grip={grip} label={t.card.move(task.title)} />}
          </>
        )}
      </div>
      {open && <Card key={task.id} line={line} waiting={waiting} s={s} now={now} onFold={onOpen} />}
    </li>
  );
}

export const GripButton = ({ grip, label }: { grip: Grip; label: string }) => (
  <button className="grip" {...(grip.handle.onKeyDown ? { "aria-label": label, "aria-description": t.card.moveHow } : { "aria-hidden": true, tabIndex: -1 })} {...grip.handle}>
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5.5h11M2.5 10.5h11" /></svg>
  </button>
);

const Star = ({ label }: { label?: string }) => (
  <svg className="sign" viewBox="0 0 16 16" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
    <path d="M8 1.6l1.95 4.1 4.45.6-3.25 3.1.8 4.45L8 11.7l-3.95 2.15.8-4.45L1.6 6.3l4.45-.6z" />
  </svg>
);

/** Значки повтора и переноса: у названия в списке и рядом со своей настройкой в карточке */
const mark = (d: string) => ({ label }: { label?: string }) => {
  const tip = useTip(label);
  return <span className="mark" {...(label ? { role: "img", "aria-label": label, ...tip.on } : { "aria-hidden": true })}><svg viewBox="0 0 16 16" aria-hidden="true"><path d={d} /></svg>{tip.shown}</span>;
};
const Again = mark("M2.5 7.2a5.6 5.6 0 0 1 10-2.4M12.9 1.9v3.2H9.7M13.5 8.8a5.6 5.6 0 0 1-10 2.4M3.1 14.1v-3.2h3.2");
const Onward = mark("M1.8 8h8.7M7 4.3L10.7 8 7 11.7M14 3.2v9.6");
/** Булавка: дело останется в своём дне */
const Stays = mark("M5 2h6M6.2 2v4.6L4 9.4h8L9.8 6.6V2M8 9.4V14");

/** Карточка только что добавленного дела: стоит под полем, даже если дело на другом дне */
export const Fresh = ({ line, s, now, onFold }: { line: Line; s: Snapshot; now: Now; onFold: () => void }) => (
  <ul className="fresh"><TaskRow key={line.task.id} line={line} s={s} now={now} open onOpen={onFold} /></ul>
);

/** Правка названия с курсором в конце */
export const editEnd = (field: HTMLTextAreaElement | null | undefined) => {
  if (!field) return;
  field.focus();
  field.setSelectionRange(field.value.length, field.value.length);
};
/** Пустое место справа от названия в той же строке */
export const toTitleEnd = (e: React.MouseEvent<HTMLElement>) => editEnd(e.currentTarget.parentElement?.querySelector<HTMLTextAreaElement>("textarea.name"));

/** Название правится там же, где написано, и видно целиком. Ширину поля меряет невидимая копия текста (.fits в styles.css), высоту — useGrow */
export function Title({ value, label, save, onFold }: { value: string; label: string; save: (title: string) => void; onFold: () => void }) {
  const [title, setTitle] = useState(value);
  const field = useGrow(title);
  return (
    <span className="fits" data-text={title}><textarea ref={field} className="name" cols={1} rows={1} aria-label={label} value={title} maxLength={300} enterKeyHint="done"
      // Enter — название готово, карточка сворачивается: остальное в ней правят мышью
      onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.blur(); onFold(); } }}
      // Справа от короткой строки — как справа от поля: правка с курсором в конце
      onMouseDown={(e) => { if (e.button === 0 && pastText(e.currentTarget, e.clientX, e.clientY)) { e.preventDefault(); editEnd(e.currentTarget); } }}
      onChange={(e) => {
        // Название — одна строка: вставленные переносы становятся пробелами
        const text = e.target.value.replace(/\s*\n\s*/g, " ");
        setTitle(text);
        if (text.trim()) save(text.trim());
      }} /></span>
  );
}

export const Chip = ({ on, children, ...rest }: { on?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" className={on ? "chip on" : "chip"} aria-pressed={!!on} {...rest}>{children}</button>
);

const intoView = (el: HTMLElement | null) => { el?.focus({ preventScroll: true }); el?.scrollIntoView({ block: "nearest" }); };

/** Пункт меню «Новая категория»; номера категорий такими не бывают */
const NEW = "new";

function Card({ line, waiting, s, now, onFold }: { line: Line; waiting?: number; s: Snapshot; now: Now; onFold: () => void }) {
  const { task } = line;
  const r = task.rule;
  const once = r.type === "once";
  const event = isEvent(task);
  const work = line.done ? undefined : working(task, line.slot, Date.now(), TZ);
  const [newCat, setNewCat] = useState<string | null>(null);
  /** У повторяющегося дела спрашиваем, какие разы удалить */
  const [asking, setAsking] = useState(false);
  const which = useRef<HTMLDivElement>(null);
  // Вопрос открылся — сразу на первую кнопку: Enter её нажмёт
  useEffect(() => { if (asking) intoView(which.current?.querySelector("button") ?? null); }, [asking]);
  // Сначала Escape убирает вопрос или поле новой категории, потом сворачивает карточку
  useEscape(asking ? () => setAsking(false) : newCat !== null ? () => setNewCat(null) : null);
  const sure = useRemove(() => void removeTask(task));
  /** У повторяющегося сам вопрос, какие разы удалить, — уже подтверждение */
  const remove = (repeat = false) => (once ? sure.press(repeat) : setAsking(true));
  // Delete (на Mac — «delete», то есть Backspace) удаляет раскрытое дело, если не пишут в поле
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== "Delete" && e.key !== "Backspace") || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing || e.defaultPrevented || asking) return;
      if (e.target instanceof HTMLElement && e.target.closest("textarea, select, [contenteditable], input:not([type=checkbox]):not([type=radio])")) return;
      e.preventDefault();
      remove(e.repeat);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });
  const date = once && !r.week && !r.backlog ? parseDate(r.date) : null;
  /** Цели, к которым ещё идут, с нынешнего года; прежняя остаётся видна */
  const goals = s.goals.filter((g) => g.id === task.goal || (!g.done && g.year >= dayParts(now.day).y)).sort((a, b) => a.year - b.year || Number(inFocus(b)) - Number(inFocus(a)));
  const move = (rule: Rule) => void schedule(task, rule);
  const today = fmtDay(now.day);
  /** Просроченный раз повторяющегося дела: его одного можно перенести на сегодня или завтра */
  const late = !once && line.since !== undefined && !line.done;
  /** Сегодняшний раз тоже можно унести на завтра. Если завтра у дела и так свой раз, незачем: их стало бы два */
  const movable = late || (!once && !event && !line.done && line.slot.slice(0, 10) === today && !matchesDay(r, now.day + 1));
  const shift = (day: number) => leave((fresh) => (fresh.moved?.[line.slot] ?? line.slot.slice(0, 10)) !== fmtDay(day) && void moveSlot(fresh, line.slot, day));
  /** Прошедшая дата, которую выбрали в этой открытой карточке: дело с переносом туда не встанет, пока не снимут галочку */
  const [picked, setPicked] = useState<string>();
  const chosen = date !== null && date < now.day && picked === r.date;
  // Дату набирают и с клавиатуры, по цифре: подсказка ждёт, пока закончат
  const [told, setTold] = useState(false);
  useEffect(() => {
    setTold(false);
    if (!chosen) return;
    const timer = setTimeout(() => setTold(true), 700);
    return () => clearTimeout(timer);
  }, [chosen, picked]);
  /** Сняли «до отметки»: просроченное остаётся на сегодня, пока не отметят. Прошедшую дату, которую только что выбрали сами, не трогаем */
  const uncarry = () => {
    const rule = { ...r, carry: undefined };
    if (chosen) return move(rule);
    if (once) return move(date !== null && date < now.day ? { ...rule, date: today } : rule);
    const at = task.moved?.[line.slot];
    if (!late || (at && at > today)) return move(rule);
    void schedule(task, rule, undefined, { moved: { ...task.moved, [line.slot]: today } });
  };
  /**
   * Оценка и «жду». В широкой карточке стоят рядом с датой и временем, в узкой — рядом с категорией: какая из двух видна, решают стили.
   * Время переключается по кругу, «жду» — отдельно: это не время, а другой блок списка. Туда дело уходит, когда карточку закроют (stay.ts).
   */
  const est = (at: "wide" | "narrow") => !event && (
    <div className={`est ${at}`} role="group" aria-label={t.card.estimate}>
      <Chip on={!!task.est} aria-label={`${t.card.estimate}: ${task.est ? fmtEstimate(task.est) : "—"}`} title={t.card.estimate} onClick={() => void editTask(task, { est: nextEstimate(task.est) })}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6" /><path d="M8 4.8V8l2.2 1.6" /></svg>{task.est ? fmtEstimate(task.est) : "—"}
      </Chip>
      <Chip on={task.est === 0} title={t.card.zero} onClick={() => void editTask(task, { est: task.est === 0 ? null : 0 })}>{t.card.wait}</Chip>
    </div>
  );
  /** Закрыть карточку и сделать. Закрываясь, она сохраняет недописанное время: сначала даём ей это, потом берём свежую запись */
  const leave = (act: (fresh: WithId<Task>) => unknown) => {
    flushSync(onFold);
    const fresh = getSnapshot().tasks.find((x) => x.id === task.id);
    if (fresh) void act(fresh);
  };
  /** Кнопки дня срабатывают сразу: карточка сворачивается, дело уходит на новое место */
  const send = (to: (r: Rule) => Rule) => leave((fresh) => {
    const rule = to(fresh.rule);
    const place = (x: Rule) => (x.backlog ? "backlog" : `${x.date}${x.week ? " week" : ""}`);
    if (place(rule) !== place(fresh.rule)) void schedule(fresh, rule);
  });

  return (
    <div className="card">
      {work && (
        <div className="chips" role="group" aria-label={t.card.working}>
          <span className="label">{t.card.working}</span>
          <Chip on aria-label={t.card.unbegin} onClick={() => void unbegin(line)}>{work.until ? t.card.until(clock(work.until)) : t.card.from(clock(work.at))}</Chip>
        </div>
      )}
      {/* У дела без времени откладывать нечего; отложенное раньше можно отменить */}
      {s.bell && !event && !line.done && (line.min !== null || waiting !== undefined) && !r.week && !r.backlog && (parseDate(line.slot.slice(0, 10)) ?? parseDate(r.date) ?? now.day) <= now.day && (
        <div className="chips" role="group" aria-label={t.card.snooze}>
          <span className="label">{t.card.snooze}</span>
          {line.min !== null && <Chip onClick={() => void snooze(line, 15)}>{t.card.min15}</Chip>}
          {line.min !== null && <Chip onClick={() => void snooze(line, 60)}>{t.card.hour1}</Chip>}
          {waiting !== undefined && <Chip on aria-label={t.card.dontRemind(clock(waiting))} onClick={() => void unsnooze(line)}>{t.card.until(clock(waiting))}</Chip>}
        </div>
      )}
      {/* Выбор дня виден всегда, чтобы карточка не прыгала. У повторяющегося дела «Сегодня» и «Завтра» переносят только один раз, просроченный или сегодняшний, остальное бледное */}
      {/* Дата на кнопке: «Сегодня» и «Завтра» считаются от настоящего сегодня, а открыт может быть другой день */}
      <div className="chips even dated" role="group" aria-label={t.card.when}>
        <Chip on={once ? date === now.day : movable && (task.moved?.[line.slot] ?? today) <= today} disabled={!once && !movable} onClick={() => (once ? send((x) => onDay(x, now.day)) : shift(now.day))}>{t.choice.today} <small>{shortDate(now.day)}</small></Chip>
        <Chip on={once ? date === now.day + 1 : movable && task.moved?.[line.slot] === fmtDay(now.day + 1)} disabled={!once && !movable} onClick={() => (once ? send((x) => onDay(x, now.day + 1)) : shift(now.day + 1))}>{t.choice.tomorrow} <small>{shortDate(now.day + 1)}</small></Chip>
        <Chip on={once && !!r.week} disabled={!once || event} onClick={() => send(() => ({ type: "once", date: fmtDay(weekStart(now.day)), week: true }))}>{t.choice.week} <small>{shortDate(weekStart(now.day), weekStart(now.day) + 6)}</small></Chip>
        <Chip on={once && !!r.backlog} disabled={!once || event} onClick={() => send(() => ({ type: "once", backlog: true }))}>{t.choice.backlog} <small>{t.choice.noDate}</small></Chip>
      </div>
      <When est={est("wide")} line={line} now={now} move={move} uncarry={uncarry} onPick={setPicked} past={told && chosen ? date : null} setKind={(on) => {
        if (!on) void setEvent(task, false);
        else void setEvent(task, true, line.since !== undefined);
      }} />

      <div className="picks">
        <div className="pick">
          {newCat === null && est("narrow")}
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

        {!event && s.blocks.length > 0 && (
          <div className="pick">
            <span className="stack"><svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="4.5" rx="1.2" /><path d="M2.5 10.5h11M2.5 13.5h11" /></svg></span>
            <select aria-label={t.card.block} value={s.blocks.some((b) => b.id === task.block) ? task.block : ""} onChange={(e) => void editTask(task, { block: e.target.value || undefined })}>
              <option value="">{t.card.noBlock}</option>
              {s.blocks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
        )}
        {!event && goals.length > 0 && (
          <div className="pick">
            <i className="dot aim" />
            <select aria-label={t.goals.pick} value={goals.some((g) => g.id === task.goal) ? task.goal : ""} onChange={(e) => void editTask(task, { goal: e.target.value || undefined })}>
              <option value="">{t.goals.none}</option>
              {goals.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
            </select>
          </div>
        )}
      </div>

      <NoteField text={task.note ?? ""} label={t.card.note} max={4000} save={(x) => void editTask(task, { note: x.trim() || undefined })} onEnter={onFold} />

      <div className="ends">
        {!asking ? <>{once ? sure.button : <button className="btn danger" onClick={() => remove()}>{t.card.remove}</button>}<button className="btn" onClick={onFold}>{t.card.close}</button></> : (
          <div className="which" role="group" aria-label={t.card.remove} ref={which} onKeyDown={(e) => {
            // Стрелки ходят по кнопкам, Enter нажимает выбранную
            const by = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
            if (!by) return;
            e.preventDefault();
            const all = [...e.currentTarget.querySelectorAll("button")];
            all[(all.indexOf(document.activeElement as HTMLButtonElement) + by + all.length) % all.length]?.focus();
          }}>
            <button className="btn danger" onClick={() => leave((x) => removeOne({ task: x, slot: line.slot }))}>{t.card.removeOne(slotText(line))}</button>
            <button className="btn danger" onClick={() => leave((x) => removeNext({ task: x, slot: line.slot }))}>{t.card.removeNext}</button>
            <button className="btn danger" onClick={() => leave(removeTask)}>{t.card.removeAll}</button>
            <button className="btn" onClick={() => setAsking(false)}>{t.common.cancel}</button>
          </div>
        )}
      </div>
    </div>
  );
}


/** Дата, время и повтор. Меняется сразу, отдельной кнопки «Сохранить» нет. */
function When({ line, est, now, move, uncarry, onPick, past, setKind }: { line: Line; est: ReactNode; now: Now; move: (r: Rule) => void; uncarry: () => void; onPick: (date: string) => void; /** Выбранный прошедший день, на который не пускает перенос */ past: number | null; setKind: (event: boolean) => void }) {
  const { task } = line;
  const r = task.rule;
  const free = !!(r.week || r.backlog);
  const once = r.type === "once";
  const event = isEvent(task);
  const kind: Repeat = r.type === "daily" && (r.every ?? 1) > 1 ? "days" : r.type;
  // У ежегодного показываем ближайший раз, а не самый первый
  const startDay = (r.type === "yearly" ? firstDay(r, now.day) : null) ?? parseDate(r.date) ?? now.day;
  const setTimes = (times: string[]) => {
    const { allDay: _a, times: _t, interval: _i, week: _w, backlog: _b, ...rest } = r;
    const sorted = [...new Set(times)].sort();
    move({ ...rest, ...(free && { date: fmtDay(now.day) }), ...(sorted.length ? { times: sorted } : { allDay: true }) });
  };
  const times = r.times ?? [];

  return (
    <div className="when">
      <div className="first">
        <select className="kind" aria-label={t.card.kind} value={event ? "event" : "task"} onChange={(e) => setKind(e.target.value === "event")}>
          <option value="task">{t.card.task}</option>
          <option value="event">{t.card.event}</option>
        </select>
        <span className="repeat">
          <Again />
          <select aria-label={t.card.repeat} value={kind} onChange={(e) => void setRepeat(line, e.target.value as Repeat)}>
            <option value="once">{t.card.once}</option>
            <option value="daily">{t.card.daily}</option>
            <option value="days">{t.card.days}</option>
            <option value="weekly">{t.card.weekly}</option>
            <option value="monthly">{t.card.monthly}</option>
            <option value="yearly">{t.card.yearly}</option>
          </select>
        </span>
      </div>
      {(kind === "once" || kind === "yearly") && (
        <input type="date" aria-label={t.card.date} value={free ? "" : fmtDay(startDay)} onChange={(e) => {
          const d = parseDate(e.target.value);
          if (d === null || dayParts(d).y < 2020) return;
          onPick(fmtDay(d));
          move(kind === "yearly" ? { ...r, date: fmtDay(d) } : onDay(r, d));
        }} />
      )}
      {kind === "days" && <label>{t.card.every[0]}<Num value={r.every!} min={2} max={365} label={t.card.everyLabel} onDone={(n) => move({ ...r, every: n })} />{t.card.every[1]}</label>}
      {kind === "monthly" && (r.days?.length === 1 && r.days[0] > 0
        ? <label>{t.card.monthDay[0]}<Num value={r.days[0]} min={1} max={31} label={t.card.monthDayLabel} onDone={(n) => move({ ...r, days: [n] })} />{t.card.monthDay[1]}</label>
        : <span className="hint">{whenText(event ? { ...r, carry: undefined } : r, now.day)}</span>)}
      {times.map((time, i) => {
        const input = <TimeInput key={`${i}:${time}`} value={time} onDone={(v) => setTimes(v ? times.map((x, j) => (j === i ? v : x)) : times.filter((_, j) => j !== i))} />;
        // Конец события — рядом с началом и переносится вместе с ним. Пустое поле стоит всегда: ничего не появляется и не сдвигается
        return event && times.length === 1 ? (
          <span key="span" className="span">
            {input}
            <span className="till">{t.card.till}</span>
            <TimeInput key={`end:${task.end ?? ""}`} value={task.end ?? ""} label={t.card.end} onDone={(v) => void editTask(task, { end: v || undefined })} />
          </span>
        ) : input;
      })}
      {/* Несколько времён в день нужны повторам: «таблетки в 9, 15 и 21». У разового второе время только путало бы */}
      {(kind !== "once" || !times.length) && !(event && times.length === 1 && task.end) && <TimeInput key={`new:${times.length}`} value="" adding={times.length > 0} onDone={(v) => v && setTimes([...times, v])} />}
      {est}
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
      {!free && !event && !r.allDay && (
        <label className="carry">
          <input type="checkbox" checked={!!task.nag} onChange={(e) => void editTask(task, { nag: e.target.checked || undefined })} /> {t.card.nag}
        </label>
      )}
      {!free && !event && (
        // Вместо галочки — тот же значок, что у названия в списке; слова говорят, что сейчас
        <label className="carry turn">
          <input type="checkbox" aria-label={t.card.carry} checked={!!r.carry} onChange={(e) => (e.target.checked ? move({ ...r, carry: true }) : uncarry())} />
          <span className="face">{r.carry ? <Onward /> : <Stays />}</span>{r.carry ? t.card.onward : t.card.stays}
        </label>
      )}
      {!event && r.carry && past !== null && <span className="hint past" role="status">{t.card.pastHow(dateText(past))}</span>}
    </div>
  );
}

function TimeInput({ value, adding, label = t.card.time, onDone }: { value: string; adding?: boolean; label?: string; onDone: (v: string) => void }) {
  const [v, setV, flush] = useDraft(value, onDone);
  const [shown, setShown] = useState(!adding);
  if (!shown) return <button type="button" className="chip" aria-label={t.card.moreTime} onClick={() => setShown(true)}>{t.card.addTime}</button>;
  return (
    <span className="time">
      <ClockInput label={label} value={v} onChange={setV} onBlur={flush} />
      {value && <button type="button" className="x" aria-label={t.card.removeTime(value)} onClick={() => onDone("")}>×</button>}
    </span>
  );
}

function Num({ value, min, max, label, onDone }: { value: number; min: number; max: number; label: string; onDone: (n: number) => void }) {
  const [v, setV, flush] = useDraft(String(value), (x) => { const n = Math.round(Number(x)); if (n >= min && n <= max) onDone(n); else setV(String(value)); });
  return <input type="number" inputMode="numeric" className="num" aria-label={label} min={min} max={max} value={v} onChange={(e) => setV(e.target.value)} onBlur={flush} />;
}
