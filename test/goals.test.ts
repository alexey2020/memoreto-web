import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Goal, WithId } from "../src/core/types";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "my.memoreto.me" });
vi.stubGlobal("BroadcastChannel", undefined);
let store: typeof import("../src/core/store");
let act: typeof import("../src/core/actions");
let goals: typeof import("../src/core/goals");
let sch: typeof import("../src/core/schedule");
const s = () => store.getSnapshot();
const goal = (title: string) => s().goals.find((g) => g.title === title) as WithId<Goal>;
const task = (title: string) => s().tasks.find((x) => x.title === title)!;
const look = (title: string) => goals.progress(goal(title).id, s().tasks, s().marks, act.nowParts().day, act.TZ);

beforeEach(async () => {
  vi.resetModules();
  // Вторник, 12 января 2027, полдень
  vi.useFakeTimers({ now: new Date(2027, 0, 12, 12), toFake: ["Date"] });
  vi.stubGlobal("indexedDB", new IDBFactory());
  store = await import("../src/core/store");
  act = await import("../src/core/actions");
  goals = await import("../src/core/goals");
  sch = await import("../src/core/schedule");
  await store.start();
});
const step = (title: string, rule: Parameters<typeof act.addTasks>[0][0]["rule"], to: string) => act.addTasks([{ title, rule }], undefined, undefined, goal(to).id);

describe("цели", () => {
  it("кварталы и год, который открывается первым", () => {
    const d = (x: string) => sch.parseDate(x)!;
    const end = (x: string, y = 2027) => sch.fmtDay(goals.quarterEnd(goals.focusQuarter(y, d(x))));
    expect([end("2027-01-01"), end("2027-06-30"), end("2027-09-30"), end("2027-12-31"), end("2026-12-14")]).toEqual(["2027-03-31", "2027-06-30", "2027-09-30", "2027-12-31", "2027-03-31"]);
    const g = { k: "goal", title: "", year: 2026, created: 0 } as const;
    expect(goals.firstYear([], d("2026-12-01"))).toBe(2027);
    expect(goals.firstYear([g], d("2026-12-01"))).toBe(2026);
    expect(goals.firstYear([], d("2026-11-30"))).toBe(2026);
  });

  it("шаги: ближайший, сделанные и неделя без шага", async () => {
    await act.addGoal("Бег", 2027);
    expect(look("Бег")).toEqual({ next: [], done: 0, last: null, idle: true });
    await step("Кроссовки", { type: "once", backlog: true }, "Бег");
    expect(look("Бег").idle).toBe(true);
    await step("Разминка", { type: "once", date: "2027-01-11", week: true }, "Бег");
    await step("Пробежка", { type: "weekly", days: [2, 4], times: ["19:00"] }, "Бег");
    await step("Забег", { type: "once", date: "2027-05-01", allDay: true }, "Бег");
    await act.addTask("Чужое", { type: "once", date: "2027-01-12", allDay: true });
    expect(look("Бег").next.map((x) => [x.line.task.title, x.day && sch.fmtDay(x.day)])).toEqual([["Пробежка", "2027-01-12"], ["Разминка", "2027-01-11"], ["Забег", "2027-05-01"], ["Кроссовки", null]]);
    await act.toggle(look("Бег").next[0].line);
    const p = look("Бег");
    expect([p.done, p.last, p.idle]).toEqual([1, act.nowParts().day, false]);
    expect(p.next.map((x) => x.line.slot)).toContain("2027-01-14 19:00");
    // Отметили и будущий раз: дальше — следующий за ним
    await act.toggle(p.next.find((x) => x.line.task.title === "Пробежка")!.line);
    expect(look("Бег").next.map((x) => x.line.slot)).toContain("2027-01-19 19:00");
  });

  it("сделанное на этой неделе снимает вопрос до понедельника", async () => {
    await act.addGoal("Бег", 2027);
    await act.focusGoal(goal("Бег").id, true);
    const needs = () => goals.needsStep(s().goals, s().tasks, s().marks, act.nowParts().day, act.TZ);
    expect(needs()).toBe(true);
    await step("Пробежка", { type: "once", date: "2027-01-12", allDay: true }, "Бег");
    expect(needs()).toBe(false);
    await act.toggle({ task: task("Пробежка"), slot: "1" });
    expect(needs()).toBe(false);
    vi.setSystemTime(new Date(2027, 0, 18, 9));
    expect(needs()).toBe(true);
    await act.reachGoal(goal("Бег").id);
    expect(needs()).toBe(false);
  });

  it("предел фокуса, новый квартал, перенос и достижение", async () => {
    for (let i = 0; i < 12; i++) await act.addGoal(`Ц${i}`, 2027);
    for (const i of [0, 1, 2]) await act.focusGoal(goal(`Ц${i}`).id, true);
    expect(act.focusFull(2027)).toBe(true);
    vi.setSystemTime(new Date(2027, 3, 1, 9));
    const q = goals.focusQuarter(2027, act.nowParts().day);
    expect(goal("Ц0").focus).toBe(q - 1);
    await act.keepFocus(2027);
    expect(goal("Ц0").focus).toBe(q);
    await act.reachGoal(goal("Ц0").id);
    expect(goals.inFocus(goal("Ц0"))).toBe(false);
    await act.carryGoal(goal("Ц1").id, 2028);
    expect([goal("Ц1").year, goal("Ц1").focus]).toEqual([2028, undefined]);
    await act.moveGoal(s().goals, goal("Ц11").id, 0);
    expect(s().goals[0].title).toBe("Ц11");
  });

  it("удаление цели оставляет дела; поздняя правка её не воскрешает", async () => {
    await act.addGoal("Бег", 2027);
    await step("Пробежка", { type: "daily", every: 1, allDay: true }, "Бег");
    await act.removeGoal(goal("Бег"));
    expect([s().goals.length, task("Пробежка").goal]).toEqual([0, undefined]);
    await act.editGoal("f".repeat(32), { proof: "призрак" });
    expect(s().goals).toHaveLength(0);
  });

  it("резервная копия хранит цели, испорченную не принимает", async () => {
    await act.addGoal("Бег", 2027);
    await act.editGoal(goal("Бег").id, { proof: "10 км <без> остановки" });
    await step("Пробежка", { type: "daily", every: 1, allDay: true }, "Бег");
    const was = structuredClone([s().goals, s().tasks]);
    const html = await store.makeBackup();
    expect(html).toContain("<h2>Цели 2027</h2>");
    expect(html).toContain("<p>10 км &#60;без&#62; остановки</p>");
    expect(store.readBackup(html.replace('"year": 2027', '"year": "ой"')).broken).toEqual(["Бег"]);
    await store.restoreBackup(store.readBackup(html));
    expect([s().goals, s().tasks]).toEqual(was);
  });
});

describe("заметка к цели", () => {
  it("сохраняется, не теряется при других правках и попадает в резервную копию", async () => {
    await act.addGoal("Полумарафон", 2027);
    await act.editGoal(goal("Полумарафон").id, { note: "По утрам\nв парке" });
    await act.editGoal(goal("Полумарафон").id, { title: "Полумарафон весной", proof: "21 км" });
    await act.focusGoal(goal("Полумарафон весной").id, true);
    expect(goal("Полумарафон весной").note).toBe("По утрам\nв парке");
    expect(await store.makeBackup()).toContain("По утрам\nв парке");
    await act.editGoal(goal("Полумарафон весной").id, { note: undefined });
    expect(goal("Полумарафон весной").note).toBeUndefined();
  });
});
