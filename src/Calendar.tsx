import { cap, dayName, TZ, type nowParts } from "./core/actions";
import { planned, span } from "./core/day";
import { t } from "./core/lang";
import { skyOf, type Sky } from "./core/sky";
import { dayNum, dayParts, daysInMonth, fmtMinutes } from "./core/schedule";
import type { Snapshot } from "./core/store";
import { SkySign } from "./SkySign";
import { useTip } from "./tip";

/** Первый день месяца, в который попадает day, со сдвигом на n месяцев */
export const monthOf = (day: number, n = 0) => { const p = dayParts(day); return dayNum(p.y, p.m + n, 1); };

/** Годы в списке: на пять лет в обе стороны. Стрелками можно уйти и дальше — тогда показанный год тоже в списке */
const yearsFor = (now: number, shown: number) => [...new Set([...Array.from({ length: 11 }, (_, i) => now - 5 + i), shown])].sort((a, b) => a - b);

/** Значок и числа месяца; что он значит — при наведении и в самом дне */
function SkyDates({ what, dates }: { what: Sky["what"]; dates: number[] }) {
  const tip = useTip(t.sun[what]);
  return <span role="img" aria-label={`${t.sun[what]}: ${dates.join(", ")}`} {...tip.on}><SkySign what={what} />{dates.join(", ")}{tip.shown}</span>;
}

/** Месяц и под ним запланированное по дням. Стоит на месте списка дня, пока не выбрали день. */
export function Calendar({ s, month, day, today, wide, onMonth, onDay }: {
  s: Snapshot; month: number; day: number; today: ReturnType<typeof nowParts>["day"]; wide: boolean;
  onMonth: (month: number) => void;
  onDay: (day: number, open?: { task: string; slot: string }) => void;
}) {
  const p = dayParts(month);
  const last = month + daysInMonth(p.y, p.m) - 1;
  // В конце месяца захватываем начало следующего: впереди всегда видна хотя бы неделя
  const until = month === monthOf(today) ? Math.max(last, today + 7) : last;
  const plan = planned(s.tasks, s.marks, Math.max(month, today), until, today, TZ);
  const busy = new Set(plan.map((x) => x.day));
  const sky = new Map<Sky["what"], number[]>();
  if (s.moon) for (const x of skyOf(month, last, TZ)) sky.set(x.what, [...(sky.get(x.what) ?? []), x.day - month + 1]);
  const name = (d: number) => `${cap(dayName(d, today))}, ${t.date.wd[dayParts(d).wd - 1]}`;
  return (
    <div className={wide ? "cols" : undefined}>
      <div>
        <div className="month">
          <div className="pickmonth">
            <select aria-label={t.day.month} value={p.m} onChange={(e) => onMonth(dayNum(p.y, Number(e.target.value), 1))}>
              {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{t.date.monthNames[i]}</option>)}
            </select>
            <select aria-label={t.day.year} value={p.y} onChange={(e) => onMonth(dayNum(Number(e.target.value), p.m, 1))}>
              {yearsFor(dayParts(today).y, p.y).map((y) => <option key={y}>{y}</option>)}
            </select>
          </div>
          {t.date.wdShort.map((x) => <small key={x} aria-hidden="true">{x}</small>)}
          {Array.from({ length: last - month + 1 }, (_, i) => month + i).map((d, i) => (
            <button key={d} className={d === today ? "today" : undefined} style={i ? undefined : { gridColumnStart: p.wd }} aria-current={d === day ? "date" : undefined}
              aria-label={`${name(d)}${busy.has(d) ? `, ${t.day.busy}` : ""}`} onClick={() => onDay(d)}>
              <span className={busy.has(d) ? "busy" : undefined}>{i + 1}</span>
            </button>
          ))}
          {sky.size > 0 && <div className="sky">{[...sky].map(([what, dates]) => <SkyDates key={what} what={what} dates={dates} />)}</div>}
        </div>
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
                      {line.min !== null && <time>{span(line.task, line.min)}{more > 0 && <small> +{more}</small>}</time>}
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
