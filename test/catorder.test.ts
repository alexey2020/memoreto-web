/** Порядок категорий: как расставил человек, новые в конце */
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import { inOrder } from "../src/core/order";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "localhost" });
vi.stubGlobal("BroadcastChannel", undefined);

let store: typeof import("../src/core/store");
let act: typeof import("../src/core/actions");
const [A, B, C, D] = ["a", "b", "c", "d"].map((x) => x.repeat(32));
const names = () => store.getSnapshot().cats.map((c) => c.name).join("");
const add = (id: string, name: string, created: number) => act.saveCategory(id, name, "#e5484d", created);

beforeEach(async () => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.resetModules();
  [store, act] = [await import("../src/core/store"), await import("../src/core/actions")];
  await store.start();
});

it("без сохранённого порядка и со сломанным всё как было; лишнее и повторы не мешают", () => {
  const list = [{ id: A }, { id: B }, { id: C }];
  for (const saved of [undefined, null, "сломано", {}, [], [5, null, D]]) expect(inOrder(saved, list)).toEqual(list);
  expect(inOrder([C, D, C, A], list).map((x) => x.id)).toEqual([C, A, B]);
  expect(inOrder([C], list).map((x) => x.id)).toEqual([C, A, B]);
});

it("перестановка запоминается; новая категория в конце, переименование и удаление порядок не сбивают", async () => {
  await add(A, "А", 1); await add(B, "Б", 2); await add(C, "В", 3);
  expect(names()).toBe("АБВ");
  act.moveCategory(C, 0);
  await vi.waitFor(() => expect(names()).toBe("ВАБ"));
  await add(D, "Г", 4);
  expect(names()).toBe("ВАБГ");
  await add(A, "Я", 1);
  await act.removeCategory(C);
  expect(names()).toBe("ЯБГ");
  await store.start();
  expect(names()).toBe("ЯБГ");
  act.moveCategory(A, 2);
  await vi.waitFor(() => expect(names()).toBe("БГЯ"));
});

it("порядок попадает в резервную копию", async () => {
  await add(A, "А", 1); await add(B, "Б", 2);
  act.moveCategory(B, 0);
  await vi.waitFor(() => expect(names()).toBe("БА"));
  const copy = store.readBackup(await store.makeBackup());
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.resetModules();
  store = await import("../src/core/store");
  await store.start();
  expect(names()).toBe("");
  await store.restoreBackup(copy);
  expect(names()).toBe("БА");
});
