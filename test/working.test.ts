/** Дело в работе: начали, время вышло, сбросили */
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "localhost" });
vi.stubGlobal("BroadcastChannel", undefined);

let store: typeof import("../src/core/store");
let act: typeof import("../src/core/actions");
let d: typeof import("../src/core/day");
let wake: typeof import("../src/core/wake");
const MIN = 60_000;
const T0 = new Date(2026, 11, 27, 14, 20).getTime();
const today = { type: "once" as const, date: "2026-12-27", allDay: true };
const s = () => store.getSnapshot();
const get = (title = "Уборка") => s().tasks.find((x) => x.title === title)!;
const state = (slot = "1") => d.working(get(), slot, Date.now(), act.TZ);
const plan = () => ({ tasks: s().tasks, marks: s().marks, snoozes: s().snoozes, tz: act.TZ, morning: 540 });
const over = () => wake.due(plan(), T0, T0 + 5 * 60 * MIN).map((a) => [a.title, a.body, (a.at - T0) / MIN]);
const undo = async () => { s().notice!.undo!(); await vi.waitFor(() => 0); await new Promise((r) => setTimeout(r, 20)); };

beforeEach(async () => {
  vi.useFakeTimers({ now: T0, toFake: ["Date"] });
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.resetModules();
  [store, act, d, wake] = [await import("../src/core/store"), await import("../src/core/actions"), await import("../src/core/day"), await import("../src/core/wake")];
  await store.start();
  await act.addTask("Уборка", today);
});
afterEach(() => vi.useRealTimers());

it("начали дело на час: одно уведомление через час, и сервер разбудит в эту минуту", async () => {
  await act.editTask(get(), { est: 60 });
  expect([state(), over()]).toEqual([undefined, []]);
  await act.begin({ task: get(), slot: "1" });
  expect(state()).toEqual({ at: T0, until: T0 + 60 * MIN });
  expect(over()).toEqual([["Уборка", "Время вышло", 60]]);
  expect(wake.wakeTimes(plan(), T0)[0]).toBe(T0 + 60 * MIN);
  // Дали больше времени — напомним позже
  await act.editTask(get(), { est: 120 });
  expect(over()).toEqual([["Уборка", "Время вышло", 120]]);
});

it("без оценки — просто в работе; «жду» и событие начать нельзя", async () => {
  await act.begin({ task: get(), slot: "1" });
  expect([state(), over()]).toEqual([{ at: T0, until: undefined }, []]);
  await act.editTask(get(), { est: 0 });
  expect([state(), over()]).toEqual([undefined, []]);
  await act.editTask(get(), { est: 30 });
  await act.setEvent(get(), true);
  expect([state(), over()]).toEqual([undefined, []]);
});

it("сделали или сбросили — уведомления не будет; сняли отметку — снова в работе", async () => {
  await act.editTask(get(), { est: 60 });
  await act.begin({ task: get(), slot: "1" });
  await act.toggle({ task: get(), slot: "1" });
  expect(over()).toEqual([]);
  await act.toggle({ task: get(), slot: "1" });
  expect(state()).toBeDefined();
  await act.unbegin({ task: get(), slot: "1" });
  expect([state(), over(), get().started]).toEqual([undefined, [], undefined]);
});

it("случайное начало отменяется", async () => {
  await act.begin({ task: get(), slot: "1" });
  await undo();
  expect(state()).toBeUndefined();
});

it("на следующий день снова не начато, но начатое перед полуночью дорабатывает своё время", async () => {
  await act.editTask(get(), { est: 60 });
  vi.setSystemTime(new Date(2026, 11, 27, 23, 30));
  await act.begin({ task: get(), slot: "1" });
  vi.setSystemTime(new Date(2026, 11, 28, 0, 20));
  expect(state()).toBeDefined();
  vi.setSystemTime(new Date(2026, 11, 28, 0, 31));
  expect(state()).toBeUndefined();
});

it("отложили — больше не в работе; перенос и сегодняшнее время не сбивают", async () => {
  await act.begin({ task: get(), slot: "1" });
  await act.schedule(get(), { ...today, carry: undefined });
  await act.schedule(get(), { type: "once", date: "2026-12-27", times: ["18:00"] });
  expect(state()).toBeDefined();
  await act.schedule(get(), { ...today, date: "2026-12-28" });
  expect(state()).toBeUndefined();
});

it("у повторяющегося дела начат только этот раз; перенесли его на завтра — не начат", async () => {
  await act.addTask("Чтение", { type: "daily", every: 1, times: ["08:00", "20:00"] });
  const now = (slot: string) => !!d.working(get("Чтение"), slot, Date.now(), act.TZ);
  const [a, b] = ["2026-12-27 08:00", "2026-12-27 20:00"];
  await act.begin({ task: get("Чтение"), slot: a });
  await act.begin({ task: get("Чтение"), slot: b });
  expect([now(a), now(b), now("2026-12-28 08:00")]).toEqual([true, true, false]);
  await act.moveSlot(get("Чтение"), b, act.nowParts().day + 1);
  expect([now(a), now(b)]).toEqual([true, false]);
  // Завтра начали снова — вчерашнее начало не копится
  vi.setSystemTime(T0 + 24 * 60 * MIN);
  await act.begin({ task: get("Чтение"), slot: "2026-12-28 08:00" });
  expect(Object.keys(get("Чтение").started!)).toEqual(["2026-12-28 08:00"]);
});
