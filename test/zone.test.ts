import { IDBFactory } from "fake-indexeddb";
import { expect, it, vi } from "vitest";
import { wakeTimes } from "../src/core/wake";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "my.memoreto.me" });
vi.stubGlobal("BroadcastChannel", undefined);

it("общий пояс из настроек управляет днями и напоминаниями, а не часы устройства", async () => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  const store = await import("../src/core/store");
  const act = await import("../src/core/actions");
  await store.start();
  expect(store.getSnapshot().zone).toBe(null);
  expect(act.TZ).toBe(store.DEVICE_TZ);

  await store.saveShared({ zone: "America/Los_Angeles" });
  expect(store.getSnapshot().zone).toBe("America/Los_Angeles");
  expect(act.TZ).toBe("America/Los_Angeles");
  await store.saveShared({ zone: "Europe/Luxembourg" });
  expect(act.TZ).toBe("Europe/Luxembourg");

  // Дело на весь день 17 декабря: утренняя сводка в 9:00 по Люксембургу — 8:00 UTC
  await act.addTask("Оплата счетов", { type: "once", date: "2026-12-17", allDay: true });
  const s = store.getSnapshot();
  const times = wakeTimes({ tasks: s.tasks, marks: s.marks, snoozes: s.snoozes, tz: act.TZ, morning: 540 }, Date.parse("2026-12-16T12:00Z"));
  expect(times).toContain(Date.parse("2026-12-17T08:00Z"));
  expect(times).not.toContain(Date.parse("2026-12-17T17:00Z"));
});

it("непонятный пояс из чужих данных не ломает приложение: живём по часам устройства", async () => {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  const store = await import("../src/core/store");
  await store.start();
  await store.saveShared({ zone: "Mars/Olympus" });
  expect(store.getSnapshot().zone).toBe(null);
  expect(store.TZ).toBe(store.DEVICE_TZ);
});
