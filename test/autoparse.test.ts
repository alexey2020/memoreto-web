import { IDBFactory } from "fake-indexeddb";
import { expect, it, vi } from "vitest";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "my.memoreto.me" });
vi.stubGlobal("BroadcastChannel", undefined);

it("авторазбор по умолчанию выключен, включается и выключается в общих настройках", async () => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  const store = await import("../src/core/store");
  await store.start();
  expect(store.getSnapshot().autoParse).toBe(false);
  await store.setAutoParse(true);
  expect(store.getSnapshot().autoParse).toBe(true);
  await store.setAutoParse(false);
  expect(store.getSnapshot().autoParse).toBe(false);
});
