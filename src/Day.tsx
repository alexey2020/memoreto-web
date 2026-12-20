import { useEffect, useState, useSyncExternalStore } from "react";
import { AddBar } from "./AddBar";
import { Calendar, monthOf } from "./Calendar";
import { cap, dayName, finish, moveTask, onDay, schedule, setWaiting, toggle, TZ, type nowParts } from "./core/actions";
import { buildDay, nextLine, type Line } from "./core/day";
import { estimateTotal } from "./core/estimate";
import { t } from "./core/lang";
import { dayParts, fmtDay, parseDate, weekStart } from "./core/schedule";
import { dateText } from "./core/words";
import type { Snapshot } from "./core/store";
import { useDrag, type Across } from "./drag";
import { FocusGoals } from "./FocusGoals";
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

/** Две колонки: слева день, справа неделя. Перетаскивать дела между ними на узком экране некуда */
const WIDE = matchMedia("(min-width: 900px)");
const useWide = () => useSyncExternalStore((fn) => { WIDE.addEventListener("change", fn); return () => WIDE.removeEventListener("change", fn); }, () => WIDE.matches);

/** Стрелки нужны там, где печатают и выбирают. В пустом поле добавления двигать нечего: курсор остаётся в нём после каждого дела */
const typing = (el: EventTarget | null) => el instanceof HTMLElement && !!el.closest("input, select, textarea") && !(el.matches(".add textarea") && !(el as HTMLTextAreaElement).value);

/** Дела по времени стоят по часам, готовые — как отмечены; остальные можно двигать. across — унести в другой блок */
function Lines({ lines, sortable, across, drop, inWait, shown, s, now, onOpen }: { lines: Line[]; sortable: boolean; across?: Across; drop: boolean; inWait?: boolean; shown?: Line; s: Snapshot; now: ReturnType<typeof nowParts>; onOpen: (x: Target | null) => void }) {
  const tasks = lines.map((l) => l.task);
  const grip = useDrag(tasks.map((x) => x.id), sortable ? (id, to) => moveTask(tasks, id, to) : undefined, across);
  return (
    <ul data-drop={drop || undefined}>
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
  /** Только что добавленное кнопкой «+»: пока карточка раскрыта, дело стоит под полем, а не в списке */
  const [freshId, setFresh] = useState<string | null>(null);
  const fresh = s.tasks.find((x) => x.id === freshId);
  /** Пример с первого экрана — в поле. Объект, а не строка: тот же пример можно нажать ещё раз */
  const day = now.day + shift;
  /** Открыт календарь: первый день показанного месяца */
  const [month, setMonth] = useState<number | null>(null);
  const full = buildDay(s.tasks, s.marks, day, now.day, TZ);
  const total = estimateTotal([...full.allDay, ...full.timed].map((l) => l.task.est));
  const v = fresh ? buildDay(s.tasks.filter((x) => x !== fresh), s.marks, day, now.day, TZ) : full;
  // Дела, где жду других, — отдельным блоком над «Готово», и со временем тоже
  const waits = (l: Line) => l.task.est === 0;
  const allDay = v.allDay.filter((l) => !waits(l));
  const timed = v.timed.filter((l) => !waits(l));
  const wait = [...v.allDay, ...v.timed].filter(waits);
  const sections: [string, Line[]][] = [[t.day.events, v.events], [t.day.allDay, allDay], [t.day.timed, timed], [t.day.week, v.week], [t.day.wait, wait], [t.day.done, v.done]];
  // От смены повтора или времени срабатывание получает другое имя — карточка при этом не закрывается
  const same = open ? sections.flatMap(([, l]) => l).filter((l) => l.task.id === open.task) : [];
  const shown = same.find((l) => l.slot === open?.slot) ?? same[0];
  // Прошедшая неделя закончилась: переносить на неё нечего
  const weekly = weekStart(day) >= weekStart(now.day);
  const wide = useWide();
  const toWeek = (task: Line["task"], to: number) => void schedule(task, { type: "once", date: fmtDay(weekStart(day)), week: true }, { list: v.week.map((l) => l.task), to });
  const toDay = (task: Line["task"], to: number) => void schedule(task, onDay(task.rule, day), { list: allDay.map((l) => l.task), to });
  const tasksOf = (lines: Line[]) => lines.map((l) => l.task);
  /** Куда ещё можно унести строку из списка и что тогда сделать */
  const acrossFor = (lines: Line[]): Across => {
    const week = (i: number) => wide && weekly && lines[i].task.rule.type === "once" && !lines[i].done;
    return {
      // Положить в «Готово» — то же, что отметить; вынести оттуда — снять отметку
      to: (i) => lines === v.done ? ["day", "wait"]
        : lines === v.week ? [...(week(i) ? ["day"] : []), ...(wide ? ["done"] : [])]
        : [lines === wait ? "day" : "wait", ...(week(i) ? ["week"] : []), "done"],
      drop: (i, to, at) => {
        const line = lines[i];
        const task = line.task;
        if (to === "done") void finish(line);
        else if (lines === v.done) {
          void toggle(line);
          if ((to === "wait") !== (task.est === 0)) setWaiting(task, to === "wait", { list: tasksOf(to === "wait" ? wait : allDay), to: at });
        }
        else if (to === "week") toWeek(task, at);
        else if (to === "wait") setWaiting(task, true, { list: tasksOf(wait), to: at });
        else if (lines === wait) setWaiting(task, false, { list: tasksOf(allDay), to: at });
        else toDay(task, at);
      },
    };
  };
  const near = Math.abs(shift) <= 1;
  const wd = t.date.wd[dayParts(day).wd - 1];
  const go = (n: number, to: Target | null = null) => { setShift(n); setOpen(to); setFresh(null); setMonth(null); if (target) onGone(); };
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
  const empty = <p className="empty">{t.day.empty}</p>;
  /** Блок, куда можно положить: пустой виден, только пока тянут (.hollow), а «Жду», «Готово» и неделя — всегда, чтобы было видно, куда класть */
  const section = ([name, lines]: [string, Line[]], target?: string, shownEmpty = false) => lines.length > 0 ? (
    <section key={name} data-target={target}>
      <h2>{name}</h2>
      <Lines lines={lines} sortable={lines === allDay || lines === v.week || lines === wait} drop={!!target} inWait={lines === wait}
        across={lines === v.events ? undefined : acrossFor(lines)} shown={shown} s={s} now={now} onOpen={(x) => { setOpen(x); setFresh(null); }} />
    </section>
  ) : target ? <section key={name} data-target={target} className={shownEmpty ? undefined : "hollow"}><h2>{name}</h2></section> : null;
  const [sEvents, sAll, sTimed, sWeek, sWait, sDone] = sections;

  return (
    <>
      <header className="days">
        <button className={month === null && shift === 0 ? "chip on today" : "chip today"} aria-pressed={month === null && shift === 0} onClick={() => go(0)}>{t.choice.today}</button>
        <button className="arrow" aria-label={month === null ? t.day.prev : t.day.prevMonth} onClick={() => turn(-1)}>‹</button>
        <button className="day" onClick={() => setMonth(month === null ? monthOf(day) : null)} aria-expanded={month !== null} title={month === null ? t.day.calendar : t.day.fold}>
          <h1>{month === null ? dateText(day, dayParts(day).y !== dayParts(now.day).y) : t.date.month(dayParts(month).y, dayParts(month).m)}</h1>
          <span className="hint">{month !== null ? t.day.fold : [near ? `${dayName(day, now.day)}, ${wd}` : wd, total && `⏱ ${total}`].filter(Boolean).join(" · ")}</span>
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
      {month === null && !wide && <FocusGoals s={s} now={now} />}
      {month !== null ? <Calendar s={s} month={month} day={day} today={now.day} wide={wide} onDay={(d, to) => go(d - now.day, to)} />
      : !wide && !fresh && sections.every(([, l]) => !l.length) && empty}
      {month !== null ? null : wide ? (
        <div className="cols">
          <div data-zone="day">
            <FocusGoals s={s} now={now} />
            {section(sEvents)}
            {section(sTimed)}
            {/* Пустой день выглядит как пустая неделя: один заголовок */}
            {section(sAll, "day", !allDay.length && !timed.length)}
            {section(sWait, "wait", true)}
            {section(sDone, "done", true)}
          </div>
          {weekly && (
            <div data-zone="week">
              {section(sWeek, "week", true)}
            </div>
          )}
        </div>
      ) : [section(sEvents), section(sTimed), section(sAll, "day"), section(sWeek), section(sWait, "wait", true), section(sDone, "done", true)]}
    </>
  );
}
