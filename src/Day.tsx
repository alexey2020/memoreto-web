import { useEffect, useState, useSyncExternalStore } from "react";
import { AddBar } from "./AddBar";
import { Calendar, monthOf } from "./Calendar";
import { cap, dayName, finish, moveTask, onDay, place, schedule, toggle, TZ, type nowParts } from "./core/actions";
import { type Builtin } from "./core/blocks";
import { buildDay, nextLine, type Line } from "./core/day";
import { estimateTotal, finishAt } from "./core/estimate";
import { t } from "./core/lang";
import { dayParts, fmtDay, fmtMinutes, parseDate, weekStart } from "./core/schedule";
import { dateText } from "./core/words";
import { skyOf } from "./core/sky";
import { sunOf, sunTime, type Sun } from "./core/sun";
import { getSnapshot, type Snapshot } from "./core/store";
import { useDrag, type Across } from "./drag";
import { FocusGoals } from "./FocusGoals";
import { SkySign, SunSign } from "./SkySign";
import { Fresh, TaskRow } from "./TaskRow";
import { SaveCode, Welcome } from "./Welcome";

type Target = { task: string; slot: string };
/** В каком дне дело из уведомления: сегодня, а если уже нет — в дне срабатывания */
function shiftFor(go: Target, s: Snapshot, today: number): number {
  const has = (d: number) => Object.values(buildDay(s.tasks, s.marks, d, today, TZ)).some((ls: Line[]) => ls.some((l) => l.task.id === go.task && l.slot === go.slot));
  const task = s.tasks.find((x) => x.id === go.task);
  const day = parseDate(go.slot.slice(0, 10)) ?? parseDate(task?.rule.date);
  return !has(today) && day !== null && has(day) ? day - today : 0;
}

const SunLine = ({ sun }: { sun: Sun }) => (
  <span role="img" aria-label={typeof sun === "string" ? t.sun[sun] : t.sun.both(sunTime(sun.rise), sunTime(sun.set))}>
    <SunSign />
    {typeof sun === "string" ? t.sun[sun] : `${sunTime(sun.rise)}–${sunTime(sun.set)}`}
  </span>
);

/** Две колонки: слева день, справа неделя. Перетаскивать дела между ними на узком экране некуда */
const WIDE = matchMedia("(min-width: 900px)");
const useWide = () => useSyncExternalStore((fn) => { WIDE.addEventListener("change", fn); return () => WIDE.removeEventListener("change", fn); }, () => WIDE.matches);

/** Стрелки нужны там, где печатают и выбирают. В списках месяца и года влево и вправо листают месяцы, как и без них. В пустом поле добавления двигать нечего: курсор остаётся в нём после каждого дела */
const typing = (el: EventTarget | null) => el instanceof HTMLElement && !!el.closest("input, select, textarea") && !el.closest(".pickmonth") && !(el.matches(".add textarea") && !(el as HTMLTextAreaElement).value);

/** Дела по времени стоят по часам, готовые — как отмечены; остальные можно двигать. across — унести в другой блок */
function Lines({ lines, sortable, across, drop, inWait, shown, s, now, onOpen, first }: { lines: Line[]; first?: React.ReactNode; sortable: boolean; across?: Across; drop: boolean; inWait?: boolean; shown?: Line; s: Snapshot; now: ReturnType<typeof nowParts>; onOpen: (x: Target | null) => void }) {
  const tasks = lines.map((l) => l.task);
  const grip = useDrag(tasks.map((x) => x.id), sortable ? (id, to) => moveTask(tasks, id, to) : undefined, across);
  return (
    <ul data-drop={drop || undefined}>
      {first}
      {lines.map((l, i) => (
        <TaskRow key={`${l.task.id}:${l === shown ? "open" : l.slot}`} line={l} s={s} now={now} open={l === shown} grip={grip(i)} inWait={inWait} onOpen={() => onOpen(l === shown ? null : { task: l.task.id, slot: l.slot })} />
      ))}
    </ul>
  );
}

export function Day({ s, now, go: target, onGone }: { s: Snapshot; now: ReturnType<typeof nowParts>; go: Target | null; onGone: () => void }) {
  /** Сдвиг от сегодня: в полночь список сам переходит на новый день */
  const [shift, setShift] = useState(() => (target ? shiftFor(target, s, now.day) : 0));
  const [open, setOpen] = useState<Target | null>(target);
  /** Раскрытое дело, было ли оно в блоке «Жду» и в каком своём блоке стояло, когда его раскрыли */
  const [held, setHeld] = useState<{ task: string; wait: boolean; block?: string } | null>(null);
  /** Только что добавленное кнопкой «+»: пока карточка раскрыта, дело стоит под полем, а не в списке */
  const [freshId, setFresh] = useState<string | null>(null);
  /** Свой блок, где нажали «+»: в нём открыто поле нового дела */
  const [adding, setAdding] = useState<string | null>(null);
  const fresh = s.tasks.find((x) => x.id === freshId);
  /** Пример с первого экрана — в поле. Объект, а не строка: тот же пример можно нажать ещё раз */
  const day = now.day + shift;
  /** Открыт календарь: первый день показанного месяца */
  const [month, setMonth] = useState<number | null>(null);
  const full = buildDay(s.tasks, s.marks, day, now.day, TZ);
  const ahead = [...full.allDay, ...full.timed];
  // Во сколько закончу — только сегодня: в другие дни отсчитывать не от чего
  const end = shift === 0 ? finishAt(ahead, now.min) : undefined;
  const total = estimateTotal(ahead.map((l) => l.task.est), end === undefined ? undefined : sunTime(end));
  const v = fresh ? buildDay(s.tasks.filter((x) => x !== fresh), s.marks, day, now.day, TZ) : full;
  // Дела, где жду других, — отдельным блоком над «Готово», и со временем тоже
  // Раскрытая карточка стоит в том блоке, где её открыли: «жду» и выбранный блок переносят дело, когда её закроют
  const opened = open && s.tasks.find((x) => x.id === open.task);
  if ((held?.task ?? null) !== (opened?.id ?? null)) setHeld(opened ? { task: opened.id, wait: opened.est === 0, block: opened.block } : null);
  const waits = (l: Line) => (l.task.id === opened?.id && l.task.id === held?.task ? held.wait : l.task.est === 0);
  // Свои блоки: их дела без времени стоят в них, а не в «В течение дня»
  const own = s.blocks;
  const blockOf = (l: Line) => { const id = l.task.id === opened?.id && l.task.id === held?.task ? held.block : l.task.block; return own.find((b) => b.id === id); };
  const loose = v.allDay.filter((l) => !waits(l));
  const allDay = loose.filter((l) => !blockOf(l));
  const blocks = own.map((b) => ({ id: b.id, name: b.name, lines: loose.filter((l) => blockOf(l) === b) }));
  const timed = v.timed.filter((l) => !waits(l));
  const wait = [...v.allDay, ...v.timed].filter(waits);
  const all = [v.events, allDay, timed, ...blocks.map((b) => b.lines), v.week, wait, v.done];
  // От смены повтора или времени срабатывание получает другое имя — карточка при этом не закрывается
  const same = open ? all.flat().filter((l) => l.task.id === open.task) : [];
  const shown = same.find((l) => l.slot === open?.slot) ?? same[0];
  // Прошедшая неделя закончилась: переносить на неё нечего
  const weekly = weekStart(day) >= weekStart(now.day);
  const wide = useWide();
  const toWeek = (task: Line["task"], to: number) => void schedule(task, { type: "once", date: fmtDay(weekStart(day)), week: true }, { list: v.week.map((l) => l.task), to });
  const toDay = (task: Line["task"], block: string, to: number) => void schedule(task, onDay(task.rule, day), { list: tasksOf(inBlock(block)), to }, blockFor(task, block));
  const tasksOf = (lines: Line[]) => lines.map((l) => l.task);
  /** Блок — «day» или номер своего */
  const inBlock = (block: string) => blocks.find((b) => b.id === block)?.lines ?? allDay;
  /** Положили в «В течение дня» — дело выходит из своего блока */
  const blockFor = (task: Line["task"], block: string) => (block !== "day" ? { block } : task.block ? { block: undefined } : {});
  /** Куда ещё можно унести строку из списка и что тогда сделать */
  const acrossFor = (lines: Line[]): Across => {
    const week = (i: number) => wide && weekly && lines[i].task.rule.type === "once" && !lines[i].done;
    /** Блоки этого дня для строки. Дело со временем всё равно встанет в «По времени», поэтому своих блоков у него нет */
    const today = (i: number) => ["day", ...(lines[i].min === null ? own.map((c) => c.id) : [])];
    const from = lines === allDay ? "day" : blocks.find((b) => b.lines === lines)?.id;
    return {
      // Положить в «Готово» — то же, что отметить; вынести оттуда — снять отметку
      to: (i) => lines === v.done ? [...today(i), "wait"]
        : lines === v.week ? [...(week(i) ? today(i) : []), ...(wide ? ["done"] : [])]
        : [...(lines === wait ? today(i) : ["wait", ...(from ? today(i).filter((x) => x !== from) : [])]), ...(week(i) ? ["week"] : []), "done"],
      drop: (i, to, at) => {
        const line = lines[i];
        const task = line.task;
        if (to === "done") void finish(line);
        else if (lines === v.done) {
          void toggle(line);
          const patch = { ...((to === "wait") !== (task.est === 0) && { est: to === "wait" ? 0 : null }), ...(to !== "wait" && line.min === null && blockFor(task, to)) };
          if (Object.keys(patch).length) place(task, patch, { list: tasksOf(to === "wait" ? wait : inBlock(to)), to: at });
        }
        else if (to === "week") toWeek(task, at);
        else if (to === "wait") place(task, { est: 0 }, { list: tasksOf(wait), to: at });
        else if (lines === v.week) toDay(task, to, at);
        else place(task, { ...(lines === wait && { est: null }), ...(line.min === null && blockFor(task, to)) }, { list: tasksOf(inBlock(to)), to: at });
      },
    };
  };
  // Фаза Луны, равноденствие или солнцестояние этого дня: не запись, поэтому не нажимается
  const sky = s.moon ? skyOf(day, day, TZ).map((x) => (
    <li key={x.what} className="task">
      <div className="row"><span className="check"><SkySign what={x.what} /></span><div className="title"><time>{fmtMinutes(x.min)}</time><span>{t.sun[x.what]}</span></div></div>
    </li>
  )) : [];
  const near = Math.abs(shift) <= 1;
  const wd = t.date.wd[dayParts(day).wd - 1];
  const go = (n: number, to: Target | null = null) => { setShift(n); setOpen(to); setFresh(null); setAdding(null); setMonth(null); if (target) onGone(); };
  /** Стрелки листают дни, а при открытом календаре — месяцы */
  const turn = (by: number) => (month === null ? go(shift + by) : setMonth(monthOf(month, by)));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && month !== null && !typing(e.target)) return setMonth(null);
      const by = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
      if (!by || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.isComposing || typing(e.target) || document.querySelector(".sorting")) return;
      e.preventDefault();
      turn(by);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });
  const empty = <p key="empty" className="empty">{t.day.empty}</p>;
  /** Блок, куда можно положить: пустой виден, только пока тянут (.hollow), а «Жду», «Готово», неделя и свои блоки — всегда, чтобы было видно, куда класть */
  const section = (name: string, lines: Line[], target?: string, shownEmpty = false) => {
    const mine = own.some((b) => b.id === target);
    const open = mine && adding === target;
    const full = lines.length > 0 || (lines === v.events && sky.length > 0);
    if (!full && !target) return null;
    return (
      <section key={target ?? name} data-target={target} className={full || shownEmpty ? undefined : "hollow"} onKeyDown={open ? (e) => { if (e.key === "Escape" && e.target instanceof HTMLElement && e.target.closest(".add")) setAdding(null); } : undefined}>
        {mine ? <h2 className="own">{name}<button aria-label={open ? t.day.closeAdd : t.day.addTo(name)} aria-expanded={open} className={open ? "shut" : undefined} onClick={() => setAdding(open ? null : target!)}>+</button></h2> : <h2>{name}</h2>}
        {open && <AddBar s={s} now={now} day={day} block={target} onFresh={(id) => {
          // Карточка раскрывается прямо в блоке; срок из текста увёл дело на другой день — под верхним полем
          const now2 = getSnapshot();
          const here = !!id && Object.values(buildDay(now2.tasks, now2.marks, day, now.day, TZ)).some((ls: Line[]) => ls.some((l) => l.task.id === id));
          setOpen(here ? { task: id!, slot: "" } : null);
          setFresh(here ? null : id);
        }} />}
        {full && <Lines lines={lines} first={lines === v.events ? sky : undefined} sortable={lines !== v.events && lines !== timed && lines !== v.done} drop={!!target} inWait={lines === wait}
          across={lines === v.events ? undefined : acrossFor(lines)} shown={shown} s={s} now={now} onOpen={(x) => { setOpen(x); setFresh(null); }} />}
      </section>
    );
  };
  const builtin: Record<Builtin, () => React.ReactNode> = {
    goals: () => !s.hideGoals && <FocusGoals key="goals" s={s} now={now} />,
    events: () => section(t.day.events, v.events),
    timed: () => section(t.day.timed, timed),
    // На широком экране пустой день выглядит как пустая неделя: один заголовок
    day: () => [section(t.day.allDay, allDay, "day", wide && !loose.length && !timed.length), !wide && !fresh && !sky.length && all.every((l) => !l.length) && empty],
    week: () => section(t.day.week, v.week, wide ? "week" : undefined, true),
    wait: () => section(t.day.wait, wait, "wait", true),
    done: () => section(t.day.done, v.done, "done", true),
  };
  const part = (id: string) => {
    const b = blocks.find((x) => x.id === id);
    return b ? section(b.name, b.lines, b.id, true) : builtin[id as Builtin]();
  };

  return (
    <>
      <header className="days">
        <button className={month === null && shift === 0 ? "chip on today" : "chip today"} aria-pressed={month === null && shift === 0} onClick={() => go(0)}>{t.choice.today}</button>
        <button className="arrow" aria-label={month === null ? t.day.prev : t.day.prevMonth} onClick={() => turn(-1)}>‹</button>
        <button className="day" onClick={() => setMonth(month === null ? monthOf(day) : null)} aria-expanded={month !== null} title={month === null ? t.day.calendar : t.day.fold}>
          <h1>{month === null ? dateText(day, dayParts(day).y !== dayParts(now.day).y) : t.date.month(dayParts(month).y, dayParts(month).m)}</h1>
          <span className="hint">{month !== null ? t.day.fold : near ? `${dayName(day, now.day)}, ${wd}` : wd}</span>
          {/* Строка стоит и пустой: иначе от дня к дню всё под шапкой прыгало бы */}
          <span className="hint sums">{month === null && total && <span>⏱ {total}</span>}{month === null && s.spot && <SunLine sun={sunOf(day, s.spot, TZ)} />}</span>
        </button>
        <button className="arrow" aria-label={month === null ? t.day.next : t.day.nextMonth} onClick={() => turn(1)}>›</button>
        <button className={month === null ? "cal" : "cal on"} aria-expanded={month !== null} aria-label={month === null ? t.day.calendar : t.day.fold} title={month === null ? t.day.calendar : t.day.fold} onClick={() => setMonth(month === null ? monthOf(day) : null)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" /><path d="M3.5 10h17M8 3v4M16 3v4" /></svg>
        </button>
      </header>
      <AddBar s={s} now={now} day={day} onFresh={setFresh} />
      {fresh && <Fresh line={nextLine(fresh, s.marks, now.day, now.min)} s={s} now={now} onFold={() => setFresh(null)} />}
      {s.saveCode && s.sync?.on && <SaveCode />}
      <Welcome s={s} />
      {month !== null ? <Calendar s={s} month={month} day={day} today={now.day} wide={wide} onMonth={setMonth} onDay={(d, to) => go(d - now.day, to)} />
        : !wide ? s.order.map(part)
        : (
          <div className="cols">
            <div data-zone="day">{s.order.filter((id) => id !== "week").map(part)}</div>
            {weekly && <div data-zone="week">{part("week")}</div>}
          </div>
        )}
    </>
  );
}
