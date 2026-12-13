import { useState } from "react";
import { AddBar } from "./AddBar";
import { dayName, moveTask, TZ, type nowParts } from "./core/actions";
import { buildDay, nextLine, type Line } from "./core/day";
import { estimateTotal } from "./core/estimate";
import { t } from "./core/lang";
import { dayParts, parseDate } from "./core/schedule";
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

/** Дела по времени стоят по часам, готовые — как отмечены; остальные можно двигать */
function Lines({ lines, sortable, shown, s, now, onOpen }: { lines: Line[]; sortable: boolean; shown?: Line; s: Snapshot; now: ReturnType<typeof nowParts>; onOpen: (x: Target | null) => void }) {
  const tasks = sortable ? lines.map((l) => l.task) : [];
  const grip = useDrag(tasks.map((x) => x.id), (id, to) => moveTask(tasks, id, to));
  return (
    <ul>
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
  const near = Math.abs(shift) <= 1;
  const wd = t.date.wd[dayParts(day).wd - 1];
  const go = (n: number) => { setShift(n); setOpen(null); setFresh(null); if (target) onGone(); };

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
      {s.welcome ? <Welcome s={s} /> : !fresh && sections.every(([, l]) => !l.length) && <p className="empty">{t.day.empty}</p>}
      {sections.map(([name, lines]) => lines.length > 0 && (
        <section key={name}>
          <h2>{name}</h2>
          <Lines lines={lines} sortable={lines === v.allDay || lines === v.week} shown={shown} s={s} now={now} onOpen={(x) => { setOpen(x); setFresh(null); }} />
        </section>
      ))}
    </>
  );
}
