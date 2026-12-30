/** Анонимной статистики больше нет: страница ничего о себе не сообщает и забывает то, что помнила для счёта */
import { IDBFactory } from "fake-indexeddb";
import { expect, it, vi } from "vitest";
import { SETTINGS_ID } from "../src/core/types";

it("на сервер не уходит ничего, следы на устройстве стёрты, остальные настройки целы", async () => {
  const calls: string[] = [];
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("fetch", async (url: string) => (calls.push(url), new Response(null, { status: 204 })));
  const store = await import("../src/core/store");
  const act = await import("../src/core/actions");
  await store.start();
  await store.write([[SETTINGS_ID, { k: "set", stats: true, morning: 480, place: "Работа" }]]);
  await store.setLocal("visit", "2026-12-29");
  await store.setLocal("used", { notes: "2026-12-29" });
  await store.setLocal("saveCode", true);
  await store.start();
  await store.setHint("day", false);
  await act.addTasks([{ title: "А", rule: { type: "once", backlog: true } }, { title: "Б", rule: { type: "once", backlog: true } }]);
  await act.addNote("В");
  await new Promise((r) => setTimeout(r, 30));
  expect(calls).toEqual([]);
  expect([await store.getLocal("visit"), await store.getLocal("used"), await store.getLocal("saveCode")]).toEqual([undefined, undefined, true]);
  expect(store.getSnapshot()).toMatchObject({ morning: 480, place: "Работа" });
});
