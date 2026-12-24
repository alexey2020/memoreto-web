/** Блоки дня: порядок, свои блоки, скрытые цели и переход от категорий «блоком» */
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import { blockOrder, BUILTIN } from "../src/core/blocks";
import type { Data } from "../src/core/types";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "localhost" });
vi.stubGlobal("BroadcastChannel", undefined);

let store: typeof import("../src/core/store");
let act: typeof import("../src/core/actions");
const [A, B, CAT] = ["a", "b", "c"].map((x) => x.repeat(32));
const rule = { type: "once" as const, date: "2026-12-23", allDay: true };
const s = () => store.getSnapshot();
const get = (title: string) => s().tasks.find((x) => x.title === title)!;

beforeEach(async () => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.resetModules();
  [store, act] = [await import("../src/core/store"), await import("../src/core/actions")];
  await store.start();
});

it("порядок: недостающее встаёт на обычное место, лишнее и повторы отбрасываются", () => {
  const own = [{ id: A }, { id: B }];
  expect(blockOrder(undefined, [])).toEqual([...BUILTIN]);
  expect(blockOrder(undefined, own)).toEqual(["goals", "events", "timed", "day", A, B, "week", "wait", "done"]);
  expect(blockOrder([B, "done", "done", "нет такого", 5, "goals"], own)).toEqual([B, "done", "goals", "events", "timed", "day", A, "week", "wait"]);
  expect(blockOrder("сломано", own)).toHaveLength(9);
});

it("перестановка блоков запоминается, новый блок и удаление её не сбивают", async () => {
  await act.saveBlock(A, "Личное", 1);
  act.moveBlock(A, 0);
  act.moveBlock("done", 1);
  await act.saveBlock(B, "Дом", 2);
  expect(s().order).toEqual([A, "done", "goals", "events", "timed", "day", B, "week", "wait"]);
  await act.removeBlock(A);
  expect(s().order).toEqual(["done", "goals", "events", "timed", "day", B, "week", "wait"]);
  await store.setHideGoals(true);
  await store.start();
  expect([s().hideGoals, s().order[0], s().blocks.map((b) => b.name)]).toEqual([true, "done", ["Дом"]]);
});

it("дело встаёт в блок, выходит из него и не пропадает, когда блок удалили", async () => {
  await act.saveBlock(A, "Личное", 1);
  await act.saveCategory(CAT, "Дом", "#e5484d", 1);
  await act.addTasks([{ title: "а", rule }, { title: "б", rule }], CAT, undefined, undefined, A);
  await act.addTask("в", rule);
  await act.editTask(get("в"), { est: 30, note: "заметка" });
  act.place(get("в"), { block: A }, { list: [get("а"), get("б")], to: 1 });
  expect(get("в")).toMatchObject({ block: A, est: 30, note: "заметка", rule });
  expect(s().tasks.map((x) => x.title)).toEqual(["а", "в", "б"]);
  await act.schedule(get("в"), { ...rule, date: "2026-12-30" });
  expect(get("в").block).toBe(A);
  act.place(get("в"), { block: undefined });
  expect(get("в").block).toBeUndefined();
  await act.removeBlock(A);
  expect(get("а")).toMatchObject({ cat: CAT, rule });
  expect(s().tasks.map((x) => x.block)).toEqual([undefined, undefined, undefined]);
});

it("категория «блоком» становится блоком с тем же именем: дела в нём и в своей категории", async () => {
  await store.write([[CAT, { k: "cat", name: "Личное", color: "#e5484d", created: 5, block: true } as Data]]);
  await act.addTask("а", rule, CAT);
  await act.addTask("б", rule);
  await store.start();
  const [block] = s().blocks;
  expect([s().blocks.length, block.name, s().cats[0].name]).toEqual([1, "Личное", "Личное"]);
  expect(s().cats[0]).not.toHaveProperty("block");
  expect(get("а")).toMatchObject({ cat: CAT, block: block.id });
  expect(get("б").block).toBeUndefined();
  // Второй раз ничего не заводится, а удалённый блок не возвращается
  await act.removeBlock(block.id);
  await store.start();
  expect(s().blocks).toEqual([]);
});
