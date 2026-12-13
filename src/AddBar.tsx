import { useState } from "react";
import { useGrow } from "./grow";
import { addShop, addTasks, dayName, newId, setNotice, TZ, whenText, type nowParts } from "./core/actions";
import { estimateMark } from "./core/estimate";
import { askParse, type Failure } from "./core/neuroparse";
import { parseTasks, type Parsed } from "./core/parse";
import { fmtDay, weekStart, type Rule } from "./core/schedule";
import { hasShopPrefix, shopItems } from "./core/shop";
import { t } from "./core/lang";
import type { Snapshot } from "./core/store";

/** Строка под полем всегда одной высоты: подсказка, что получится, выбор «когда?» или итог последнего действия */
export function NoticeLine({ s, hint }: { s: Snapshot; hint: string }) {
  if (!s.notice) return <p className="line hint">{hint}</p>;
  return (
    <p className="line" role="status">
      <span className={s.notice.soft ? "soft" : "cut"}>{s.notice.text}</span>
      {s.notice.undo && <button className="link" onClick={s.notice.undo}>{t.common.undo}</button>}
    </p>
  );
}

/** onFresh — раскрыть карточку этого нового дела; null — свернуть: человек пишет следующее */
export function AddBar({ s, now, day, backlog, cat, onFresh }: { s: Snapshot; now: ReturnType<typeof nowParts>; day: number; backlog?: boolean; cat?: string; onFresh: (id: string | null) => void }) {
  const [text, setText] = useState("");
  /** Нейроразбор этого текста: идёт, готов или не получился. Текст поправили — он больше не действует */
  const [neuro, setNeuro] = useState<{ text: string; got: Parsed[] | Failure | null } | null>(null);
  const mine = neuro?.text === text ? neuro : null;
  const smart = Array.isArray(mine?.got) ? mine.got : null;
  // До шести строк
  const field = useGrow(text, 168);
  const shop = hasShopPrefix(text) ? shopItems(text) : null;
  const list = text.trim() && !shop ? smart ?? parseTasks(text, now) : [];
  const p = list[0];
  const many = list.length > 1;

  const on = (d: number): Rule => ({ type: "once", date: fmtDay(d), allDay: true });
  const later: Rule = { type: "once", backlog: true };
  const choices: [string, Rule][] = [
    ...(day !== now.day && day !== now.day + 1 ? [[dayName(day, now.day), on(day)] as [string, Rule]] : []),
    [t.choice.today, on(now.day)],
    [t.choice.tomorrow, on(now.day + 1)],
    [t.choice.week, { type: "once", date: fmtDay(weekStart(now.day)), week: true }],
    [t.choice.backlog, later],
  ];
  // Что выберет Enter, если срок в тексте не нашёлся: открытый сейчас день или бэклог
  const usual = backlog ? choices.length - 1 : day === now.day + 1 ? 1 : 0;

  /** rule — для дел, у которых срок в тексте не нашёлся */
  const add = (rule: Rule, unfold = false) => {
    const ready = list.filter((x) => x.title);
    if (!ready.length) return;
    const id = newId();
    void addTasks(ready.map((x) => ({ ...x, rule: x.rule ?? rule, nag: x.nag && !!x.rule })), cat, id);
    setText("");
    if (!unfold || ready.length > 1) return;
    onFresh(id);
    // Клавиатура телефона закрыла бы карточку
    (document.activeElement as HTMLElement | null)?.blur();
  };
  const ask = async () => {
    setNeuro({ text, got: null });
    const got = await askParse(text, now, TZ);
    // Пока ждали, текст могли изменить и спросить снова
    setNeuro((old) => (old?.text === text ? { text, got } : old));
    // Не получилось — скажем об этом и вернём то, что поняло само устройство
    if (!Array.isArray(got)) setTimeout(() => setNeuro((old) => (old?.got === got && old.text === text ? null : old)), 5000);
  };
  const wand = s.neuro.includes("parse") && !smart && <button type="button" className="link" disabled={!!mine} onClick={() => void ask()}>{mine && !mine.got ? t.add.asking : t.add.ask}</button>;
  const extra = (x: Parsed) => estimateMark(x.est) + (x.nag ? ` · ${t.add.nag}` : "");
  /** Срок у всех один — называем его и дела, разный — дела со сроками */
  const summary = () => {
    const when = list.map((x) => whenText(x.rule!, now.day) + extra(x));
    return new Set(when).size === 1 ? `${when[0]}: ${list.map((x) => x.title).join(", ")}` : list.map((x, i) => `${x.title} (${when[i]})`).join(", ");
  };
  /** Enter добавляет сразу, «+» ещё и раскрывает карточку дела */
  const submit = (unfold = false) => {
    if (shop?.length) {
      void addShop(shop);
      setText("");
      setNotice({ text: t.did.toShop(shop.join(", ")) });
    } else add(choices[usual][1], unfold);
  };

  return (
    <form className="add" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="field">
        <textarea
          ref={field}
          value={text}
          rows={1}
          onChange={(e) => { setText(e.target.value); onFresh(null); if (s.notice) setNotice(null); }}
          onKeyDown={(e) => {
            // Enter добавляет, новая строка — Shift+Enter или вставка готового списка
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            submit();
          }}
          placeholder={backlog ? t.add.backlog : t.add.day}
          aria-label={t.add.label}
          enterKeyHint="done"
          autoComplete="off"
          maxLength={8000}
        />
        <button type="button" className="plus" aria-label={shop || many ? t.common.add : t.add.plus} disabled={!(p?.title || shop?.length)} onClick={() => submit(true)}>+</button>
      </div>
      {shop ? <p className="line">{shop.length ? <span className="cut">{t.add.shop(shop.join(", "))}</span> : <span className="hint">{t.add.shopEmpty}</span>}</p>
        : !text.trim() ? <NoticeLine s={s} hint={t.add.example} />
        : typeof mine?.got === "string" ? <p className="line" role="status"><span className="soft">{t.add.failed[mine.got]}</span></p>
        : !p?.title ? <p className="line hint">{t.add.noTitle}</p>
        : list.every((x) => x.rule) ? (
          <div className="line">
            {many ? <span className="two">{smart && "✨ "}<b>{t.counts.tasks(list.length)}</b> — {summary()}</span>
              // Рядом с кнопкой тесно: дело и срок друг под другом, чтобы срок не обрезало
              : s.neuro.includes("parse") ? <span className="pair"><b>{smart && "✨ "}{p.title}</b><span>{whenText(p.rule!, now.day) + extra(p)}</span></span>
              : <span className="cut"><b>{p.title}</b> — {whenText(p.rule!, now.day)}</span>}
            {wand}
          </div>
        ) : (
          <div className="line"><div className="chips scroll">
            {smart && !many && <span>✨ {p.title}</span>}
            {many && <b>{t.counts.tasks(list.length)}</b>}
            {choices.map(([name, rule], i) => (
              <button type="button" key={name} className={i === usual ? "chip on" : "chip"} onClick={() => add(rule)}>{name}</button>
            ))}
          </div>{wand}</div>
        )}
    </form>
  );
}
