import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";

let store: typeof import("../src/core/store");
let act: typeof import("../src/core/actions");
const s = () => store.getSnapshot();
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("fetch", async () => new Response(null, { status: 204 }));
  store = await import("../src/core/store");
  act = await import("../src/core/actions");
  await store.start();
});

it("подсказки: у нового человека открыты все, закрывает и открывает их только он сам", async () => {
  const all = [...store.SCREENS];
  expect(s().hints).toEqual(all);
  await act.addTask("Банк", { type: "once", backlog: true });
  await store.start();
  expect(s().hints).toEqual(all);
  await store.setHint("day", false);
  await store.setHint("day", false);
  await act.removeTask(s().tasks[0]);
  await store.start();
  expect(s().hints).toEqual(all.filter((x) => x !== "day"));
  await store.setHint("day", true);
  await store.start();
  expect([...s().hints].sort()).toEqual([...all].sort());
  await store.setHint("day", false);
  await store.eraseAll();
  expect(s().hints).toEqual(all);
});
it("подсказки закрыты у того, кто уже пользовался, и у того, кто закрыл прежнее приветствие", async () => {
  await act.addTask("Банк", { type: "once", backlog: true });
  await store.setLocal("hints", undefined);
  await store.start();
  expect(s().hints).toEqual([]);
  await store.eraseAll();
  await store.setLocal("hints", undefined);
  await store.setLocal("greeted", true);
  await store.start();
  expect(s().hints).toEqual([]);
});
