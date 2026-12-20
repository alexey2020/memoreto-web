import { cap, dayName, TZ, type nowParts } from "./core/actions";
import { planned } from "./core/day";
import { t } from "./core/lang";
import { dayNum, dayParts, daysInMonth, fmtMinutes } from "./core/schedule";
import type { Snapshot } from "./core/store";

/** Первый день месяца, в который попадает day, со сдвигом на n месяцев */
export const monthOf = (day: number, n = 0) => { const p = dayParts(day); return dayNum(p.y, p.m + n, 1); };

/** Месяц и под ним запланированное по дням. Стоит на месте списка дня, пока не выбрали день. */
export function Calendar({ s, month, day, today, wide, onDay }: {
  s: Snapshot; month: number; day: number; today: ReturnType<typeof nowParts>["day"]; wide: boolean;
  onDay: (day: number, open?: { task: string; slot: string }) => void;
}) {
  const p = dayParts(month);
  const last = month + daysInMonth(p.y, p.m) - 1;
  // В конце месяца захватываем начало следующего: впереди всегда видна хотя бы неделя
  const until = month === monthOf(today) ? Math.max(last, today + 7) : last;
  const plan = planned(s.tasks, s.marks, Math.max(month, today), until, today, TZ);
  const busy = new Set(plan.map((x) => x.day));
  const name = (d: number) => `${cap(dayName(d, today))}, ${t.date.wd[dayParts(d).wd - 1]}`;
  return (
    <div className={wide ? "cols" : undefined}>
      <div>
        <div className="month">
          {t.date.wdShort.map((x) => <small key={x} aria-hidden="true">{x}</small>)}
          {Array.from({ length: last - month + 1 }, (_, i) => month + i).map((d, i) => (
            <button key={d} className={d === today ? "today" : undefined} style={i ? undefined : { gridColumnStart: p.wd }} aria-current={d === day ? "date" : undefined}
              aria-label={`${name(d)}${busy.has(d) ? `, ${t.day.busy}` : ""}`} onClick={() => onDay(d)}>
              <span className={busy.has(d) ? "busy" : undefined}>{i + 1}</span>
            </button>
          ))}
        </div>
        <button className="btn now" onClick={() => onDay(today)}>{cap(t.date.today)}</button>
      </div>
      <div>
        {plan.map((x) => (
          <section key={x.day}>
            <h2>{name(x.day)}</h2>
            <ul>
              {x.lines.map(({ line, more }) => {
                const color = s.cats.find((c) => c.id === line.task.cat)?.color;
                return (
                  <li key={`${line.task.id}:${line.slot}`} className="task">
                    <button className="title plan" onClick={() => onDay(x.day, { task: line.task.id, slot: line.slot })}>
                      {color && <i className="dot" style={{ background: color }} />}
                      {line.min !== null && <time>{fmtMinutes(line.min)}{more > 0 && <small> +{more}</small>}</time>}
                      <span>{line.task.title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {!plan.length && last >= today && <p className="empty">{t.day.noPlans}</p>}
      </div>
    </div>
  );
}
