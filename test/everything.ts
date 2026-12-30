/** По записи каждого вида и дела со всеми правилами. Появился новый вид или поле — без образца здесь версия не соберётся. */
import type { Rule } from "../src/core/schedule";
import type { Data, Task } from "../src/core/types";

const id = (n: number) => n.toString(16).padStart(32, "a");
const full: Required<Task> = {
  k: "task", title: "Всё сразу", note: "Заметка\nhttps://example.com", rule: { type: "daily", every: 1, times: ["07:30", "21:00"] }, cat: id(900), block: id(902), est: 30,
  created: Date.parse("2026-01-05T08:00Z"), pos: 12.5, nag: true, since: 20400, star: true, event: true, end: "19:00", ring: 1, goal: id(907), moved: { "2026-12-14 21:00": "2026-12-19" }, started: { "2026-12-14 07:30": Date.parse("2026-12-14T07:00Z") },
};
const rules: Rule[] = [
  { type: "once", date: "2026-12-18", times: ["15:00"] },
  { type: "once", date: "2026-12-10", allDay: true, carry: true },
  { type: "once", date: "2026-12-14", week: true },
  { type: "once", backlog: true },
  { type: "daily", every: 3, start: "2026-12-01", end: "2027-06-01", allDay: true },
  { type: "daily", every: 1, interval: { from: "10:00", to: "18:00", every: 120 } },
  { type: "weekly", days: [1, 3, 5], times: ["10:00"], carry: true },
  { type: "monthly", days: [25], allDay: true, carry: true },
  { type: "monthly", days: [-1], times: ["09:00"] },
  { type: "yearly", date: "2024-02-29", allDay: true, carry: true },
];
/** Виды записей, кроме дел; у каждого заполнены все поля */
const others: { [K in Exclude<Data["k"], "task" | "gone">]: Required<Extract<Data, { k: K }>> } = {
  mark: { k: "mark", task: id(0), slot: "2026-12-14 21:00", at: Date.parse("2026-12-14T09:00Z"), off: true },
  snooze: { k: "snooze", task: id(0), slot: "2026-12-14 07:30", until: Date.parse("2026-12-14T09:00Z") },
  cat: { k: "cat", name: "Дом", color: "#e5484d", created: 1 },
  block: { k: "block", name: "Личное", created: 1 },
  shop: { k: "shop", title: "Молоко", bought: true, created: 1, moved: true },
  goal: { k: "goal", title: "Бег", year: 2027, proof: "10 км", note: "По утрам\nв парке", focus: 8108, done: 1, created: 1, pos: 2 },
  note: { k: "note", text: "  if (x) {\n\treturn;\n  }\n", created: 1 },
  set: { k: "set", morning: 480, praise: "always", neuro: ["praise", "parse"], stats: false, place: "Работа", zone: "Europe/Luxembourg", moon: true, spot: { lat: 49.6, lon: 6.1 }, autoParse: true, order: ["day", "goals"], catOrder: ["нет такой"], hideGoals: true, hint: { text: "кошка + год", code: "нет такого" }, carried: true },
  ring: { k: "ring", link: "a".repeat(64), pub: "p", priv: "q", notify: true },
};
export const everything: [string, Data][] = [
  [id(0), full],
  [id(50), { k: "task", title: "День рождения", rule: { type: "yearly", date: "2026-03-14", allDay: true }, est: null, created: full.created, event: true }],
  ...rules.map((rule, i): [string, Data] => [id(i + 1), { k: "task", title: `Дело ${i}`, rule, est: null, created: full.created + i }]),
  ...Object.values(others).map((d, i): [string, Data] => [d.k === "set" ? "00000000000000000000000000000001" : d.k === "ring" ? "00000000000000000000000000000002" : id(900 + (d.k === "cat" ? 0 : i + 1)), d as Data]),
];
