/** Блокировка: ключа на устройстве нет, пока не введут пароль */
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import { newCode, withPassword } from "../src/core/crypto";

const PW = "длинный пароль";
/** Вкладки одного браузера: общее хранилище и канал, у каждой своя копия программы */
let tabs: { onmessage?: () => void }[] = [];
const calls: string[] = [];
beforeEach(() => {
  tabs = [];
  calls.length = 0;
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("BroadcastChannel", class {
    onmessage?: () => void;
    constructor() { tabs.push(this); }
    addEventListener(_: string, fn: () => void) { this.onmessage = fn; }
    postMessage() { for (const x of tabs) if (x !== this) setTimeout(() => x.onmessage?.(), 0); }
  });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => { calls.push(`${init.method} ${url}`); return new Response("{}"); });
});

async function tab() {
  vi.resetModules();
  const store = await import("../src/core/store");
  const act = await import("../src/core/actions");
  const bell = await import("../src/core/bell");
  await store.start();
  return { store, act, bell, status: () => store.getSnapshot().status, titles: () => store.getSnapshot().tasks.map((x) => x.title).sort(), add: (title: string) => act.addTask(title, { type: "once", backlog: true }) };
}
const protect = async (a: Awaited<ReturnType<typeof tab>>) => a.store.switchCode(await withPassword(newCode(), PW), { on: false, seq: 0, at: 0, made: 0, times: "" });

it("секрет стёрт из хранилища; перезагрузка не открывает; неверный пароль — нет, верный — дела на месте", async () => {
  const a = await tab();
  await a.add("Хлеб");
  await protect(a);
  const secret = a.store.currentSecret();
  await a.store.lock();
  expect(await a.store.getLocal("code")).not.toContain(secret.split(".")[1]);
  const b = await tab();
  expect(b.status()).toBe("locked");
  expect(b.titles()).toEqual([]);
  expect(b.store.hasPassword()).toBe(false);
  expect(await b.store.unlock("неверный пароль")).toBe(false);
  expect((await tab()).status()).toBe("locked");
  expect(await b.store.unlock(PW)).toBe(true);
  const c = await tab();
  expect([c.status(), c.titles()]).toEqual(["ready", ["Хлеб"]]);
  expect(c.store.currentSecret()).toBe(secret);
  expect(await c.store.getLocal("lock")).toBeUndefined();
});

it("подсказка видна на экране блокировки, а после разблокировки открыто не лежит", async () => {
  const a = await tab();
  await protect(a);
  await a.store.setPasswordHint("кошка");
  expect(await a.store.getLocal("hint")).toBeUndefined();
  await a.store.lock();
  const b = await tab();
  expect([b.status(), await b.store.lockedHint()]).toEqual(["locked", "кошка"]);
  await b.store.unlock(PW);
  expect(await (await tab()).store.lockedHint()).toBe("");
});

it("без пароля не блокируется", async () => {
  const a = await tab();
  await a.store.lock();
  expect((await tab()).status()).toBe("ready");
});

it("вторая вкладка закрывается вместе с первой, её последняя правка сохранена; открывается тоже вместе", async () => {
  const a = await tab();
  await protect(a);
  const b = await tab();
  const saving = b.add("Сыр");
  await a.store.lock();
  await saving;
  await vi.waitFor(() => expect(b.status()).toBe("locked"));
  expect(b.titles()).toEqual([]);
  await a.store.unlock(PW);
  await vi.waitFor(() => expect([b.status(), b.titles()]).toEqual(["ready", ["Сыр"]]));
});

it("страница узнаёт о блокировке от другой вкладки и открывается заново", async () => {
  const a = await tab();
  await protect(a);
  const b = await tab();
  const again = vi.fn();
  b.store.watchLock(again);
  await a.store.lock();
  await vi.waitFor(() => expect(again).toHaveBeenCalledTimes(1));
});

it("смена кода не отменяет блокировку", async () => {
  const a = await tab();
  await a.add("Хлеб");
  await protect(a);
  const locking = a.store.lock();
  await expect(protect(a)).rejects.toThrow();
  await locking;
  const b = await tab();
  expect(b.status()).toBe("locked");
  expect(await b.store.unlock(PW)).toBe(true);
  expect((await tab()).titles()).toEqual(["Хлеб"]);
});

it("стереть всё можно и без пароля", async () => {
  const a = await tab();
  await a.add("Хлеб");
  await protect(a);
  await a.store.lock();
  const b = await tab();
  await b.store.eraseAll();
  const c = await tab();
  expect([c.status(), c.titles()]).toEqual(["ready", []]);
});

it("уведомление при блокировке — без названия дела, и моменты на сервере не стираются", async () => {
  const a = await tab();
  const { localDay, fmtDay } = await import("../src/core/schedule");
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  await a.act.addTask("Тайное дело", { type: "once", date: fmtDay(localDay(Date.now(), tz)), allDay: true });
  await protect(a);
  // Утреннее время — эта минута: проверка не зависит от времени суток
  const d = new Date();
  const bell = { token: "t", morning: d.getHours() * 60 + d.getMinutes(), last: Date.now() - 3_600_000, sent: "", sentAt: 0 };
  await a.store.setLocal("bell", bell);
  const shown: string[] = [];
  const reg = {
    showNotification: async (title: string, x: { body?: string }) => void shown.push(`${title} ${x.body}`),
    getNotifications: async () => [],
    pushManager: { getSubscription: async () => ({ endpoint: "x" }) },
  } as unknown as ServiceWorkerRegistration;
  await a.bell.ring(reg);
  expect(shown.join()).toContain("Тайное дело");
  await a.store.setLocal("bell", bell);
  await a.store.lock();
  shown.length = calls.length = 0;
  await a.bell.ring(reg);
  expect(shown).toHaveLength(1);
  expect(shown[0]).toMatch(/^Memoreto /);
  expect(calls).toEqual([]);
});
