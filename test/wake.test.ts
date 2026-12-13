import { describe, expect, it } from "vitest";
import { ONCE } from "../src/core/day";
import { localToUtc, parseDate, type Rule } from "../src/core/schedule";
import type { Task, WithId } from "../src/core/types";
import { due, snoozeKey, wakeTimes, type Plan } from "../src/core/wake";

const tz = "Europe/Luxembourg";
const at = (d: string, h: number, m = 0) => localToUtc(parseDate(d)!, h * 60 + m, tz);
const task = (title: string, rule: Rule): WithId<Task> => ({ id: title, k: "task", title, rule, est: null, created: at("2026-12-01", 10) });
const plan = (tasks: WithId<Task>[], more: Partial<Plan> = {}): Plan => ({ tasks, marks: new Map(), snoozes: new Map(), tz, morning: 540, ...more });
const marked = (t: string, slot: string, when: number) => new Map([[t, new Map([[slot, { id: "m", k: "mark" as const, task: t, slot, at: when }]])]]);
const NOW = at("2026-12-12", 8);

describe("когда будить", () => {
  it("по времени — в своё время, на весь день — утром; неделя и бэклог молчат", () => {
    const p = plan([
      task("банк", { type: "once", date: "2026-12-13", times: ["09:30"] }),
      task("корм", { type: "once", date: "2026-12-12", allDay: true }),
      task("балкон", { type: "once", date: "2026-12-07", week: true }),
      task("Исландия", { type: "once", backlog: true }),
    ]);
    expect(wakeTimes(p, NOW)).toEqual([at("2026-12-12", 9), at("2026-12-13", 9, 30)]);
    expect(wakeTimes({ ...p, morning: 7 * 60 }, NOW)).toEqual([at("2026-12-13", 9, 30)]);
  });
  it("«до отметки» будит каждое утро, после отметки — нет", () => {
    const p = plan([task("долг", { type: "once", date: "2026-12-10", allDay: true, carry: true })]);
    expect(wakeTimes(p, NOW).slice(0, 2)).toEqual([at("2026-12-12", 9), at("2026-12-13", 9)]);
    expect(wakeTimes({ ...p, marks: marked("долг", ONCE, NOW) }, NOW)).toEqual([]);
  });
  it("переход на летнее время: 9:00 остаётся 9:00", () => {
    const p = plan([task("витамины", { type: "daily", every: 1, times: ["09:00"] })]);
    const t = wakeTimes(p, at("2027-03-27", 8));
    expect(t[0]).toBe(at("2027-03-27", 9));
    expect(t[1] - t[0]).toBe(23 * 3_600_000);
  });
  it("список не длиннее 500", () => {
    const p = plan([task("вода", { type: "daily", every: 1, interval: { from: "08:00", to: "22:00", every: 30 } })]);
    expect(wakeTimes(p, NOW)).toHaveLength(500);
  });
});

describe("что показать", () => {
  const bank = task("банк", { type: "once", date: "2026-12-12", times: ["09:00"] });
  const show = (p: Plan, last: number, now: number) => due(p, last, now).map((a) => `${a.title} | ${a.body}`);
  it("дело по времени и утреннее сообщение", () => {
    const p = plan([bank, task("корм", { type: "once", date: "2026-12-12", allDay: true }), task("посылка", { type: "once", date: "2026-12-12", allDay: true })]);
    expect(show(p, NOW, at("2026-12-12", 9))).toEqual(["банк | В 09:00", "Сегодня 2 дела | корм, посылка"]);
    expect(show(p, at("2026-12-12", 9), at("2026-12-12", 9) + 1000)).toEqual([]);
  });
  it("отмеченное заранее не показываем; часы отстают на полминуты — показываем", () => {
    expect(show(plan([bank], { marks: marked("банк", ONCE, NOW) }), NOW, at("2026-12-12", 9))).toEqual([]);
    expect(show(plan([bank]), NOW, at("2026-12-12", 9) - 30_000)).toEqual(["банк | В 09:00"]);
  });
  it("отложенное будит ещё раз, даже после полуночи", () => {
    const until = at("2026-12-13", 0, 10);
    const snoozes = new Map([[snoozeKey("банк", ONCE), { id: "s", k: "snooze" as const, task: "банк", slot: ONCE, until }]]);
    const p = plan([bank], { snoozes });
    expect(wakeTimes(p, at("2026-12-12", 23, 55))).toEqual([until]);
    expect(show(p, at("2026-12-12", 23, 55), until)).toEqual(["банк | Вы просили напомнить ещё раз"]);
    expect(wakeTimes({ ...p, marks: marked("банк", ONCE, NOW) }, at("2026-12-12", 23, 55))).toEqual([]);
  });
});

describe("настойчивые напоминания", () => {
  const MIN = 60_000;
  const T = at("2026-12-12", 9);
  const pill = { ...task("таблетка", { type: "once", date: "2026-12-12", times: ["09:00"] }), nag: true };
  it("каждые 5 минут, ещё 12 раз, пока не отмечено", () => {
    expect(wakeTimes(plan([pill]), NOW)).toEqual(Array.from({ length: 13 }, (_, i) => T + i * 5 * MIN));
    expect(wakeTimes(plan([pill], { marks: marked("таблетка", ONCE, T) }), T + MIN)).toEqual([]);
    expect(due(plan([pill]), T, T + 5 * MIN).map((a) => a.body)).toEqual(["В 09:00 · ещё раз"]);
    expect(due(plan([pill], { marks: marked("таблетка", ONCE, T) }), T, T + 5 * MIN)).toEqual([]);
  });
  it("накопилось несколько повторов — показываем один", () => {
    expect(due(plan([pill]), NOW, T + 31 * MIN)).toHaveLength(1);
  });
  it("отложили — прежние повторы молчат, новые идут от нового времени", () => {
    const until = T + 32 * MIN;
    const snoozes = new Map([[snoozeKey("таблетка", ONCE), { id: "s", k: "snooze" as const, task: "таблетка", slot: ONCE, until }]]);
    const w = wakeTimes(plan([pill], { snoozes }), T + 2 * MIN);
    expect(w).toEqual(Array.from({ length: 13 }, (_, i) => until + i * 5 * MIN));
    expect(due(plan([pill], { snoozes }), until, until + 5 * MIN)).toHaveLength(1);
  });
  it("повторы переходят за полночь и не наезжают на следующее время", () => {
    const late = { ...task("дверь", { type: "once", date: "2026-12-12", times: ["23:50"] }), nag: true };
    const t0 = at("2026-12-12", 23, 50);
    expect(wakeTimes(plan([late]), t0 + 11 * MIN)).toHaveLength(10);
    expect(due(plan([late]), t0 + 10 * MIN, t0 + 15 * MIN)).toHaveLength(1);
    const two = { ...task("капли", { type: "daily", every: 1, times: ["09:00", "09:12"] }), nag: true };
    expect(wakeTimes(plan([two]), NOW).slice(0, 5).map((x) => (x - T) / MIN)).toEqual([0, 5, 10, 12, 17]);
  });
  it("ежедневное дело не забивает список моментов: повторы только на ближайшие дни", () => {
    const daily = { ...task("витамины", { type: "daily", every: 1, times: ["09:00"] }), nag: true };
    expect(wakeTimes(plan([daily]), NOW)).toHaveLength(61 + 3 * 12);
  });
  it("дело на весь день не повторяется, даже если галочка осталась", () => {
    const day = { ...task("корм", { type: "once", date: "2026-12-12", allDay: true }), nag: true };
    expect(wakeTimes(plan([day]), NOW)).toEqual([T]);
  });
});
