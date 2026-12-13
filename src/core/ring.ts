/** Кольцо Pebble: ссылка и ключи — зашифрованная запись аккаунта, присланное превращается в дела бэклога. */
import { backlogTop } from "./order";
import { COLORS } from "./colors";
import { t } from "./lang";
import { newMailKeys, openMail } from "./mail";
import { getSnapshot, hasRecord, write } from "./store";
import { RING_CAT, RING_ID, type Data, type Ring } from "./types";

export interface Mail { id: string; at: number; blob: string }

const newLink = () => [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
export const ringUrl = (link: string) => `${location.origin}/ring/${link}`;
const current = (): Ring | null => {
  const r = getSnapshot().ring;
  return r && { k: "ring", link: r.link, pub: r.pub, priv: r.priv, notify: r.notify };
};
const save = (r: Ring) => write([[RING_ID, r]]);

export const connectRing = async () => save({ k: "ring", link: newLink(), ...(await newMailKeys()), notify: true });
export const changeLink = () => { const r = current(); return r ? save({ ...r, link: newLink() }) : Promise.resolve(); };
export const setRingNotify = (notify: boolean) => { const r = current(); return r ? save({ ...r, notify }) : Promise.resolve(); };
export const disconnectRing = () => write([[RING_ID, { k: "gone" }]]);
/** Сменили код доступа: ссылка прежняя, ключи новые — прежние могли остаться на потерянном устройстве */
export const renewKeys = async () => { const r = current(); if (r) await save({ ...r, ...(await newMailKeys()) }); };

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Присланное → дела. Номер дела — номер записи: два устройства не создадут два дела. Возвращает разобранные номера. */
export async function takeMail(mail: Mail[]): Promise<string[]> {
  const ring = current();
  if (!ring || !mail.length) return [];
  const changes: [string, Data][] = [];
  // Последнее сказанное — выше всех
  const tops = backlogTop(getSnapshot().tasks, mail.length);
  const done: string[] = [];
  for (const m of [...mail].sort((a, b) => a.at - b.at)) {
    if (!hasRecord(m.id)) {
      let text: string;
      try {
        text = await openMail(ring.priv, m.id, m.blob);
      } catch (e) {
        // Зашифровано ключом, которого у нас ещё нет: оставляем в ящике
        console.error(e);
        continue;
      }
      changes.push([m.id, { k: "task", title: cap(text.trim().replace(/[.!]+$/, "")).slice(0, 200), rule: { type: "once", backlog: true }, est: null, created: m.at, pos: tops.pop(), cat: RING_CAT, ring: m.at }]);
    }
    done.push(m.id);
  }
  if (changes.length) {
    if (!getSnapshot().cats.some((c) => c.id === RING_CAT)) changes.unshift([RING_CAT, { k: "cat", name: t.ring.category, color: COLORS[0], created: 0 }]);
    await write(changes);
  }
  return done;
}
