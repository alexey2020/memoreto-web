import { useState, useSyncExternalStore } from "react";
import { AddBar } from "./AddBar";
import { dayName, moveTask, onDay, schedule, TZ, type nowParts } from "./core/actions";
import { buildDay, nextLine, type Line } from "./core/day";
import { estimateTotal } from "./core/estimate";
import { t } from "./core/lang";
import { dayParts, fmtDay, parseDate, weekStart } from "./core/schedule";
import { dateText } from "./core/words";
import type { Snapshot } from "./core/store";
import { useDrag } from "./drag";
import { Fresh, TaskRow } from "./TaskRow";
import { SaveCode, Welcome } from "./Welcome";

const cap = (x: string) => x[0].toUpperCase() + x.slice(1);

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

/** Дела по времени стоят по часам, готовые — как отмечены; остальные можно двигать. carry — унести в другую колонку */
function Lines({ lines, sortable, carry, drop, shown, s, now, onOpen }: { lines: Line[]; sortable: boolean; carry?: (task: Line["task"], to: number) => void; drop: boolean; shown?: Line; s: Snapshot; now: ReturnType<typeof nowParts>; onOpen: (x: Target | null) => void }) {
  const tasks = lines.map((l) => l.task);
  const grip = useDrag(
    tasks.map((x) => x.id),
    sortable ? (id, to) => moveTask(tasks, id, to) : undefined,
    carry && { can: (i) => tasks[i].rule.type === "once" && !lines[i].done, drop: (i, to) => carry(tasks[i], to) },
  );
  return (
    <ul data-drop={drop || undefined}>
      {lines.map((l, i) => (
        <TaskRow key={`${l.task.id}:${l === shown ? "open" : l.slot}`} line={l} s={s} now={now} open={l === shown} grip={grip(i)} onOpen={() => onOpen(l === shown ? null : { task: l.task.id, slot: l.slot })} />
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
  const day = now.day + shift;
  const full = buildDay(s.tasks, s.marks, day, now.day, TZ);
  const total = estimateTotal([...full.allDay, ...full.timed].map((l) => l.task.est));
  const v = fresh ? buildDay(s.tasks.filter((x) => x !== fresh), s.marks, day, now.day, TZ) : full;
  const sections: [string, Line[]][] = [[t.day.allDay, v.allDay], [t.day.timed, v.timed], [t.day.week, v.week], [t.day.done, v.done]];
  // От смены повтора или времени срабатывание получает другое имя — карточка при этом не закрывается
  const same = open ? sections.flatMap(([, l]) => l).filter((l) => l.task.id === open.task) : [];
  const shown = same.find((l) => l.slot === open?.slot) ?? same[0];
  // Прошедшая неделя закончилась: переносить на неё нечего
  const weekly = weekStart(day) >= weekStart(now.day);
  const wide = useWide() && !s.welcome;
  const toWeek = (task: Line["task"], to: number) => void schedule(task, { type: "once", date: fmtDay(weekStart(day)), week: true }, { list: v.week.map((l) => l.task), to });
  const toDay = (task: Line["task"], to: number) => void schedule(task, onDay(task.rule, day), { list: v.allDay.map((l) => l.task), to });
  const near = Math.abs(shift) <= 1;
  const wd = t.date.wd[dayParts(day).wd - 1];
  const go = (n: number) => { setShift(n); setOpen(null); setFresh(null); if (target) onGone(); };
  const section = ([name, lines]: [string, Line[]]) => lines.length > 0 && (
    <section key={name}>
      <h2>{name}</h2>
      <Lines lines={lines} sortable={lines === v.allDay || lines === v.week} drop={lines === v.allDay || lines === v.week}
        carry={!wide || !weekly || lines === v.done ? undefined : lines === v.week ? toDay : toWeek}
        shown={shown} s={s} now={now} onOpen={(x) => { setOpen(x); setFresh(null); }} />
    </section>
  );

  return (
    <>
      <header>
        <button className="arrow" aria-label={t.day.prev} onClick={() => go(shift - 1)}>‹</button>
        <button className="day" onClick={() => go(0)} aria-label={shift ? t.day.back : undefined}>
          <h1>{cap(dayName(day, now.day))}</h1>
          <span className="hint">{[near ? `${dateText(day)}, ${wd}` : wd, total && `⏱ ${total}`].filter(Boolean).join(" · ")}</span>
        </button>
        <button className="arrow" aria-label={t.day.next} onClick={() => go(shift + 1)}>›</button>
      </header>
      <AddBar s={s} now={now} day={day} onFresh={setFresh} />
      {fresh && <Fresh line={nextLine(fresh, s.marks, now.day, now.min)} s={s} now={now} onFold={() => setFresh(null)} />}
      {!s.welcome && s.saveCode && s.sync?.on && <SaveCode />}
      {s.welcome ? <Welcome s={s} /> : !wide && !fresh && sections.every(([, l]) => !l.length) && <p className="empty">{t.day.empty}</p>}
      {wide ? (
        <div className="cols">
          <div data-zone="day">
            {!fresh && !v.allDay.length && !v.timed.length && !v.done.length && <p className="empty">{t.day.empty}</p>}
            {sections.filter(([, l]) => l !== v.week).map(section)}
          </div>
          {weekly && (
            <div data-zone="week">
              {v.week.length ? section(sections[2]) : <section><h2>{t.day.week}</h2><p className="hint">{t.day.weekEmpty}</p></section>}
            </div>
          )}
        </div>
      ) : sections.map(section)}
    </>
  );
}
