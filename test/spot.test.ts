import { IDBFactory } from "fake-indexeddb";
import { expect, it, vi } from "vitest";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "my.memoreto.me" });
vi.stubGlobal("BroadcastChannel", undefined);

it("место для рассвета и заката лежит в общих настройках: включить, обновить, выключить", async () => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  const store = await import("../src/core/store");
  await store.start();
  expect(store.getSnapshot().spot).toBe(null);
  await store.saveShared({ moon: true });
  await store.setSpot({ lat: 49.6, lon: 6.1 });
  expect(store.getSnapshot().spot).toEqual({ lat: 49.6, lon: 6.1 });
  expect(store.getSnapshot().moon).toBe(true);
  await store.setSpot({ lat: 41.4, lon: 2.2 });
  expect(store.getSnapshot().spot).toEqual({ lat: 41.4, lon: 2.2 });
  await store.setSpot(null);
  expect(store.getSnapshot().spot).toBe(null);
  expect(store.getSnapshot().moon).toBe(true);
});

it("сломанное место из чужих данных не ломает приложение", async () => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  const store = await import("../src/core/store");
  await store.start();
  await store.saveShared({ spot: { lat: 200, lon: Number.NaN } });
  expect(store.getSnapshot().spot).toBe(null);
});

it("место прежней версии, которое лежало только на устройстве, при запуске переезжает в общие настройки", async () => {
  vi.resetModules();
  const idb = new IDBFactory();
  vi.stubGlobal("indexedDB", idb);
  let store = await import("../src/core/store");
  const { seal, dataKey } = await import("../src/core/crypto");
  await store.start();
  // Так место записывала прежняя версия
  const code = await store.getLocal<string>("code");
  await store.setLocal("spot", await seal(await dataKey(code!), "spot", 1, { lat: 49.6, lon: 6.1 }));

  vi.resetModules();
  store = await import("../src/core/store");
  await store.start();
  expect(store.getSnapshot().spot).toEqual({ lat: 49.6, lon: 6.1 });
  expect(await store.getLocal("spot")).toBe(undefined);
});
