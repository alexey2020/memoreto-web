/** Перенос по умолчанию: разовое дело на день само переходит на следующий */
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import type { Rule } from "../src/core/schedule";
import type { Data, Task } from "../src/core/types";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "localhost" });
vi.stubGlobal("BroadcastChannel", undefined);

let store: typeof import("../src/core/store");
let act: typeof import("../src/core/actions");
let days: typeof import("../src/core/day");
let carry: typeof import("../src/core/carry");
const A = "a".repeat(32);
const day = (date: string, more: Partial<Rule> = {}): Rule => ({ type: "once", date, allDay: true, ...more });

beforeEach(async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-24T11:00Z"), toFake: ["Date"] });
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  [store, act, days, carry] = [await import("../src/core/store"), await import("../src/core/actions"), await import("../src/core/day"), await import("../src/core/carry")];
  await store.start();
});
const put = (rule: Rule, more: Partial<Task> = {}, id = A) => store.write([[id, { k: "task", title: "x", rule, est: null, created: Date.now(), ...more } as Data]]);
const task = (id = A) => store.getSnapshot().tasks.find((x) => x.id === id)!;
const carries = () => !!task().rule.carry;

it("новое дело переносится; повтор, событие, неделя, «Потом» и прошедший день — нет", async () => {
  const add = async (rule: Rule, end?: string) => {
    const id = store.newId();
    await act.addTasks([{ title: "x", rule, end }], undefined, id);
    return !!task(id).rule.carry;
  };
  expect(await add(day("2026-12-24"))).toBe(true);
  expect(await add({ type: "once", date: "2027-01-10", times: ["10:00"] })).toBe(true);
  expect(await add({ type: "once", date: "2026-12-24", times: ["10:00"] }, "11:00")).toBe(false);
  expect(await add(day("2026-12-23"))).toBe(false);
  expect(await add({ type: "weekly", days: [1], allDay: true })).toBe(false);
  expect(await add({ type: "once", date: "2026-12-21", week: true })).toBe(false);
  expect(await add({ type: "once", backlog: true })).toBe(false);
});

it("дело получает день — перенос включается; выключенный при смене дня остаётся выключенным", async () => {
  for (const from of [{ type: "once", backlog: true }, { type: "once", date: "2026-12-21", week: true }] as Rule[]) {
    await put(from);
    await act.schedule(task(), act.onDay(task().rule, act.nowParts().day));
    expect(carries()).toBe(true);
  }
  await act.schedule(task(), { ...task().rule, carry: undefined });
  expect(carries()).toBe(false);
  await act.schedule(task(), act.onDay(task().rule, act.nowParts().day + 1));
  expect(carries()).toBe(false);
});

it("стало повторяться — перенос выключен, перестало — включён; у повтора его включают сами", async () => {
  const line = () => days.nextLine(task(), store.getSnapshot().marks, act.nowParts().day, 0)!;
  await put(day("2026-12-24", { carry: true }));
  await act.setRepeat(line(), "weekly");
  expect(carries()).toBe(false);
  await act.schedule(task(), { ...task().rule, carry: true });
  await act.setRepeat(line(), "monthly");
  expect(carries()).toBe(true);
  await act.schedule(task(), { ...task().rule, carry: undefined });
  await act.setRepeat(line(), "once");
  expect(carries()).toBe(true);
});

it("событие стало делом: сегодняшнее переносится, прошедшее остаётся на месте", async () => {
  for (const [date, on] of [["2026-12-24", true], ["2026-12-20", false]] as [string, boolean][]) {
    await put(day(date), { event: true });
    await act.setEvent(task(), false);
    expect(carries()).toBe(on);
  }
});

it("прежним делам на сегодня и дальше перенос включается один раз", async () => {
  const ids = ["b", "c", "d", "e", "f"].map((x) => x.repeat(32));
  await put(day("2026-12-24"));
  await put(day("2027-01-05"), {}, ids[0]);
  await put(day("2026-12-23"), {}, ids[1]);
  await put(day("2026-12-24"), { event: true }, ids[2]);
  await put({ type: "weekly", days: [4], allDay: true }, {}, ids[3]);
  await put(day("2026-12-24"), {}, ids[4]);
  await act.toggle({ task: task(ids[4]), slot: days.ONCE });
  const still = ids.slice(1).map((id) => task(id));
  await carry.carryOld();
  expect([carries(), !!task(ids[0]).rule.carry]).toEqual([true, true]);
  expect(ids.slice(1).map((id) => task(id))).toEqual(still);
  // Выключили сами — больше не включается
  await act.schedule(task(), { ...task().rule, carry: undefined });
  await carry.carryOld();
  expect(carries()).toBe(false);
});
