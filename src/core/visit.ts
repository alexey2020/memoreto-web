/** Раз в день сказать серверу «кто-то сегодня заходил»: без номера устройства и без данных (worker/visits.ts) */
import { getLocal, setLocal } from "./store";

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const monday = (day: string) => { const ms = Date.parse(day); return iso(ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY); };

export const today = () => iso(Date.now());

/** Что нового в этом заходе; null — сегодня уже отмечались */
export function freshVisit(last: string | undefined, now: string): { week: boolean; month: boolean } | null {
  if (last === now) return null;
  return { week: !last || monday(last) !== monday(now), month: !last || last.slice(0, 7) !== now.slice(0, 7) };
}

let busy = false;
export async function visit() {
  if (busy || document.hidden) return;
  busy = true;
  try {
    const now = today();
    const fresh = freshVisit(await getLocal<string>("visit"), now);
    if (fresh && (await fetch("/api/visit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(fresh) })).ok) await setLocal("visit", now);
  } catch {
    // Нет сети — посчитаемся в следующий раз
  }
  busy = false;
}
