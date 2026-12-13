import { useState } from "react";
import { NoticeLine } from "./AddBar";
import { addShop, clearBought, setNotice, toggleShop } from "./core/actions";
import { t } from "./core/lang";
import { shopItems } from "./core/shop";
import type { Snapshot } from "./core/store";

export function Shop({ s }: { s: Snapshot }) {
  const [text, setText] = useState("");
  const items = shopItems(text);
  const left = s.shop.filter((i) => !i.bought).length;
  return (
    <>
      <header className="plain">
        <h1>{t.shop.title}</h1>
        <span className="hint">{!s.shop.length ? t.shop.none : left ? t.shop.left(left, s.shop.length) : t.shop.all}</span>
      </header>
      <form className="add" onSubmit={(e) => { e.preventDefault(); if (items.length) { void addShop(items); setText(""); } }}>
        <div className="field">
          <input value={text} onChange={(e) => { setText(e.target.value); if (s.notice) setNotice(null); }} placeholder={t.shop.placeholder} aria-label={t.shop.label} enterKeyHint="done" autoComplete="off" maxLength={1000} />
          <button className="plus" aria-label={t.common.add} disabled={!items.length}>+</button>
        </div>
        <NoticeLine s={s} hint={t.shop.hint} />
      </form>
      <ul>
        {s.shop.map((i) => (
          <li key={i.id} className={i.bought ? "task done" : "task"}>
            <button className="row buy" role="checkbox" aria-checked={i.bought} onClick={() => toggleShop(i.id)}>
              <span className="check"><span>{i.bought ? "✓" : ""}</span></span>
              <span className="title">{i.title}</span>
            </button>
          </li>
        ))}
      </ul>
      {left < s.shop.length && <button className="btn" onClick={() => void clearBought()}>{t.shop.clear}</button>}
    </>
  );
}
