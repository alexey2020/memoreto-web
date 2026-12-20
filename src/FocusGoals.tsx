import { TZ, type nowParts } from "./core/actions";
import { firstYear, inFocus, progress } from "./core/goals";
import { t } from "./core/lang";
import type { Snapshot } from "./core/store";

/** Какую цель раскрыть, когда «Цели» откроются: её выбрали на экране «Дела» */
let wanted: string | null = null;
export const takeWanted = () => { const id = wanted; wanted = null; return id; };

/** Цели в фокусе — отдельным блоком над делами дня, по одной в строке, как в «Целях». Нажатие открывает цель там */
export function FocusGoals({ s, now }: { s: Snapshot; now: ReturnType<typeof nowParts> }) {
  // Тот же год, что открывают «Цели»: в декабре без целей на этот год — уже следующий
  const year = firstYear(s.goals, now.day);
  const goals = s.goals.filter((g) => g.year === year && inFocus(g));
  if (!goals.length) return null;
  return (
    <section>
      <h2>{t.tabs.goals}</h2>
      <ul>
        {goals.map((g) => (
          <li key={g.id} className="task goal focused">
            <div className="row">
              <a className="title" href="#goals" onClick={() => { wanted = g.id; }}>
                <span>{g.title}</span>
                {progress(g.id, s.tasks, s.marks, now.day, TZ).idle && <small className="ask">{t.goals.ask}</small>}
              </a>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
