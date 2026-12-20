/**
 * Анонимная статистика: сколькими функциями пользуются. Что уже посчитано, помнит само устройство;
 * на сервер уходит одно слово из списка и «впервые за неделю / месяц», каждое отдельно (worker/visits.ts).
 * Выключается в настройках. Пока подсказка с выключателем на экране, не отправляется ничего.
 */
import { getLocal, getSnapshot, saveShared, setLocal, subscribe } from "./store";
import type { Data, Task } from "./types";
import { freshVisit, today, visit } from "./visit";

export type Feature = "backlog" | "week" | "repeat" | "nag" | "estimate" | "many" | "notes" | "cats" | "bell" | "sync" | "ring" | "import" | "goals";

export const setStats = (on: boolean) => saveShared({ stats: on });
export const counting = () => { const s = getSnapshot(); return s.status === "ready" && s.stats && !s.hints.includes("day"); };

/** Какими функциями пользуется дело */
export const taskFeatures = (x: Pick<Task, "rule" | "nag" | "est" | "cat">): Feature[] => [
  ...(x.rule.backlog ? ["backlog" as const] : []),
  ...(x.rule.week ? ["week" as const] : []),
  ...(x.rule.type !== "once" ? ["repeat" as const] : []),
  ...(x.nag ? ["nag" as const] : []),
  ...(x.est != null ? ["estimate" as const] : []),
  ...(x.cat ? ["cats" as const] : []),
];

/** Что видно по записанному: дело создали, изменили или отметили */
export function featuresOf(changes: [string, Data][], tasks: (Task & { id: string })[]): Feature[] {
  const out = new Set<Feature>();
  for (const [, d] of changes) {
    if (d.k === "note" || d.k === "cat") out.add(({ note: "notes", cat: "cats" } as const)[d.k]);
    if (d.k === "goal") out.add("goals");
    const task = d.k === "task" ? d : d.k === "mark" ? tasks.find((x) => x.id === d.task) : undefined;
    if (task) taskFeatures(task).forEach((f) => out.add(f));
  }
  return [...out];
}

/** Сегодня уже отправлено или отправляется */
const seen = new Map<Feature, string>();
/** Отметки о разных функциях записываются в одно место — по очереди */
let queue: Promise<void> = Promise.resolve();

export function used(...list: Feature[]) {
  if (!counting()) return;
  const day = today();
  for (const f of list) {
    if (seen.get(f) === day) continue;
    seen.set(f, day);
    queue = queue.then(() => send(f, day));
  }
}

async function send(f: Feature, day: string) {
  try {
    // Пока ждали очереди, могли выключить
    if (!counting()) return void seen.delete(f);
    const fresh = freshVisit((await getLocal<Record<string, string>>("used"))?.[f], day);
    if (!fresh || (!fresh.week && !fresh.month)) return;
    const res = await fetch("/api/used", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ f, ...fresh }) });
    if (res.ok) await setLocal("used", { ...(await getLocal<Record<string, string>>("used")), [f]: day });
    else seen.delete(f);
  } catch {
    // Нет сети — посчитаемся в следующий раз
    seen.delete(f);
  }
}

/** Посещения и то, что просто включено: уведомления, синхронизация, кольцо */
export function watchUsage() {
  let state = "";
  const look = () => {
    const s = getSnapshot();
    const on: Feature[] = [...(s.bell ? ["bell" as const] : []), ...(s.sync?.on ? ["sync" as const] : []), ...(s.ring ? ["ring" as const] : [])];
    const next = `${counting()} ${on}`;
    if (next === state) return;
    state = next;
    if (counting()) void visit();
    used(...on);
  };
  look();
  subscribe(look);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) state = ""; look(); });
}
