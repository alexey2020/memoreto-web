import { useState } from "react";
import { Told } from "./AddBar";
import { moveBlock, newId, removeBlock, saveBlock } from "./core/actions";
import type { Builtin } from "./core/blocks";
import { ONCE } from "./core/day";
import { t } from "./core/lang";
import { setHideGoals, type Snapshot } from "./core/store";
import type { Block, WithId } from "./core/types";
import { useDrag, type Grip } from "./drag";
import { GripButton } from "./TaskRow";

/** Порядок блоков на экране дня; свои можно завести, назвать и удалить, цели — скрыть */
export function DayBlocks({ s }: { s: Snapshot }) {
  /** Только что добавленный: сразу пишем название */
  const [fresh, setFresh] = useState("");
  const names: Record<Builtin, string> = { goals: t.tabs.goals, events: t.day.events, timed: t.day.timed, day: t.day.allDay, week: t.day.week, wait: t.day.wait, done: t.day.done };
  const grip = useDrag(s.order, moveBlock);
  const add = () => {
    const id = newId();
    setFresh(id);
    void saveBlock(id, t.settings.newBlock);
  };
  return (
    <section>
      <h2>{t.settings.blocks}</h2>
      <p className="hint">{t.settings.blocksHint}</p>
      <ul className="blocks">
        {s.order.map((id, i) => {
          const b = s.blocks.find((x) => x.id === id);
          if (b) return <OwnRow key={id} b={b} s={s} grip={grip(i)} fresh={id === fresh} />;
          const name = names[id as Builtin];
          return (
            <li key={id} className="task">
              <div className="row">
                <span className="what" {...grip(i)?.row}>{name}</span>
                {id === "goals" && <button className={s.hideGoals ? "chip" : "chip on"} aria-label={`${name}: ${s.hideGoals ? t.settings.goalsHidden : t.settings.goalsShown}`} onClick={() => void setHideGoals(!s.hideGoals)}>{s.hideGoals ? t.settings.goalsHidden : t.settings.goalsShown}</button>}
                <GripButton grip={grip(i)!} label={t.settings.moveBlock(name)} />
              </div>
            </li>
          );
        })}
      </ul>
      <button className="btn" onClick={add}>{t.settings.addBlock}</button>
      {s.notice?.where === "blocks" && <Told notice={s.notice} />}
    </section>
  );
}

function OwnRow({ b, s, grip, fresh }: { b: WithId<Block>; s: Snapshot; grip?: Grip; fresh: boolean }) {
  const [name, setName] = useState(b.name);
  /** Прежде чем удалить блок с делами, говорим, куда они денутся */
  const [asking, setAsking] = useState(false);
  const left = s.tasks.filter((x) => x.block === b.id && !s.marks.get(x.id)?.has(ONCE)).length;
  return (
    <li className="task">
      <div className="row">
        <input aria-label={t.settings.blockName} value={name} maxLength={40} autoFocus={fresh} onFocus={(e) => fresh && e.target.select()}
          onChange={(e) => { setName(e.target.value); if (e.target.value.trim()) void saveBlock(b.id, e.target.value.trim(), b.created); }}
          onBlur={() => !name.trim() && setName(b.name)} />
        <button className="x" aria-label={t.settings.removeBlock(b.name)} onClick={() => (left ? setAsking(!asking) : void removeBlock(b.id))}>×</button>
        {grip && <GripButton grip={grip} label={t.settings.moveBlock(b.name)} />}
      </div>
      {asking && (
        <div className="ask" role="group">
          <p>{t.settings.blockBack(left)}</p>
          <div className="chips"><button className="chip danger" autoFocus onClick={() => void removeBlock(b.id)}>{t.card.remove}</button><button className="chip" onClick={() => setAsking(false)}>{t.common.cancel}</button></div>
        </div>
      )}
    </li>
  );
}
