/** Нейропохвалы и нейроразбора больше нет. У тех, кто их включал, настройка осталась в данных: она ничего не делает и не мешает */
import { IDBFactory } from "fake-indexeddb";
import { expect, it, vi } from "vitest";
import { SETTINGS_ID } from "../src/core/types";
import worker from "../worker/index";

it("прежняя настройка: отметка молчит, название дела никуда не уходит, остальные настройки целы", async () => {
  const calls: string[] = [];
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("BroadcastChannel", undefined);
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => (calls.push(`${url} ${init.body}`), new Response(null, { status: 204 })));
  const store = await import("../src/core/store");
  const act = await import("../src/core/actions");
  await store.start();
  await store.write([[SETTINGS_ID, { k: "set", praise: "always", neuro: ["praise", "parse"], morning: 480, place: "Работа" }]]);
  await act.addTask("Тайное дело", { type: "once", backlog: true });
  await act.toggle({ task: store.getSnapshot().tasks[0], slot: "1" });
  await new Promise((r) => setTimeout(r, 20));
  expect(store.getSnapshot()).toMatchObject({ notice: { text: expect.stringMatching(/^(Сделано|Done|Farita): /) }, morning: 480, place: "Работа" });
  expect(calls.filter((x) => /praise|parse|Тайное/.test(x))).toEqual([]);
});

it("страница прежней версии получает отказ, а не ответ", async () => {
  const SITE = "https://my.memoreto.me";
  for (const path of ["praise", "parse", "visit", "used"]) {
    const res = await worker.fetch(new Request(`${SITE}/api/${path}`, { method: "POST", headers: { Origin: SITE }, body: "{}" }), {} as never);
    expect(res.status).toBe(404);
  }
});
