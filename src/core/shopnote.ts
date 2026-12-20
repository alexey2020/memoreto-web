/**
 * Раздел «Покупки» убран 19.12.2026. Неотмеченные покупки один раз складываем в обычную заметку, по одной на строке.
 * Сами записи остаются в данных с пометкой moved: если раздел вернётся, он вернётся вместе с ними.
 * Покупка может прийти и позже: со старой копии, из бота или с устройства на прежней версии — она допишется туда же.
 */
import { t } from "./lang";
import { getSnapshot, newId, subscribe, write } from "./store";
import { MAX_NOTE, SHOP_NOTE_ID, type Data } from "./types";

/** since — с какого времени обмен считается свежим: пока не знаем, что на других устройствах, список был бы неполным */
export function moveShop(since: number) {
  const s = getSnapshot();
  if (s.status !== "ready" || (s.sync?.on && (s.sync.state !== "ok" || s.sync.at < since))) return;
  const left = s.shop.filter((x) => !x.bought && !x.moved);
  if (!left.length) return;
  const note = s.notes.find((x) => x.id === SHOP_NOTE_ID);
  const add = (text: string) => {
    const moved: typeof left = [];
    for (const x of left) {
      // Такая строка уже есть: список сложило другое устройство
      const next = text.split("\n").includes(x.title) ? text : `${text.replace(/\n+$/, "")}\n${x.title}`;
      if (next.length > MAX_NOTE) break;
      text = next;
      moved.push(x);
    }
    return { text, moved };
  };
  let [id, created, got] = [SHOP_NOTE_ID, note?.created ?? Date.now(), add(note?.text ?? t.shop.title)];
  // В прежнюю заметку больше не помещается ничего — начинаем новую
  if (!got.moved.length) [id, created, got] = [newId(), Date.now(), add(t.shop.title)];
  void write([[id, { k: "note", text: got.text, created }], ...got.moved.map(({ id: x, ...item }): [string, Data] => [x, { ...item, moved: true }])]);
}

export function watchShop() {
  const since = Date.now();
  const look = () => moveShop(since);
  subscribe(look);
  look();
}
