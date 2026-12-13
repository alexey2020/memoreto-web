import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FromBot } from "../src/core/botimport";
import { buildDay } from "../src/core/day";
import { RING_CAT } from "../src/core/types";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "my.memoreto.me" });
vi.stubGlobal("BroadcastChannel", undefined);

const bot = (): FromBot => ({
  cats: [{ id: 1, name: "💍 С кольца", color: "#e5484d", ring: true }, { id: 2, name: "Дом", color: "#46a758" }, { id: 3, name: "Работа", color: "#0090ff" }],
  tasks: [
    { id: 10, title: "Батарейки", rule: { type: "once", backlog: true }, cat: 1, est: 15, created: 5 },
    { id: 11, title: "Аренда", note: "💸 Заплатить 500 €", rule: { type: "monthly", days: [10], allDay: true, carry: true }, cat: 2, est: null, created: Date.parse("2026-12-10T08:00:00Z") },
    { id: 12, title: "Зарядка", rule: { type: "daily", every: 1, times: ["07:00", "20:00"] }, cat: 3, est: 0, created: Date.parse("2026-12-13T09:00:00Z"), marks: [{ slot: "2026-12-13 07:00", at: Date.parse("2026-12-13T06:10:00Z") }], snoozes: [{ slot: "2026-12-13 20:00", until: 9e12 }] },
  ],
  shop: [{ id: 1, title: "Молоко", created: 1 }],
  paused: ["Старое"],
  nag: 1,
});

async function device() {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  const store = await import("../src/core/store");
  const act = await import("../src/core/actions");
  const imp = await import("../src/core/botimport");
  await store.start();
  return { store, act, imp, s: () => store.getSnapshot() };
}

describe("перенос из бота", () => {
  let d: Awaited<ReturnType<typeof device>>;
  beforeEach(async () => { d = await device(); });

  it("до «Перенести» ничего не записано, потом всё на месте, с отметками и категориями", async () => {
    await d.act.saveCategory(d.act.newId(), "дом", "#e2b336");
    const p = await d.imp.planImport(bot());
    expect(d.s().tasks).toHaveLength(0);
    expect(p).toMatchObject({ tasks: 3, cats: 2, shop: 1, skipped: 0, paused: ["Старое"], nag: 1 });
    await d.imp.applyImport(p);
    const s = d.s();
    const t = (title: string) => s.tasks.find((x) => x.title === title)!;
    expect(t("Батарейки")).toMatchObject({ cat: RING_CAT, est: 15 });
    // Категория с тем же именем уже была — вторая не появилась
    expect(s.cats.filter((c) => c.name.toLowerCase() === "дом")).toHaveLength(1);
    expect(t("Аренда").cat).toBe(s.cats.find((c) => c.name === "дом")!.id);
    expect(s.shop.map((x) => x.title)).toEqual(["Молоко"]);
    expect(s.snoozes.size).toBe(1);
    const day = Date.parse("2026-12-13") / 86_400_000;
    const v = buildDay(s.tasks, s.marks, day, day, "Europe/Luxembourg");
    expect(v.allDay.map((l) => [l.task.title, l.since])).toEqual([["Аренда", day - 3]]);
    expect(v.timed.map((l) => l.slot)).toEqual(["2026-12-13 20:00"]);
    expect(v.done.map((l) => l.slot)).toEqual(["2026-12-13 07:00"]);
    // Вчерашнее в веб-версии не выглядит несделанным
    expect(buildDay(s.tasks, s.marks, day - 1, day, "Europe/Luxembourg").timed).toEqual([]);
  });

  it("второй перенос не создаёт повторов, не возвращает удалённое и добавляет новое", async () => {
    await d.imp.applyImport(await d.imp.planImport(bot()));
    await d.act.removeTask(d.s().tasks.find((x) => x.title === "Батарейки")!);
    await d.act.editTask(d.s().tasks.find((x) => x.title === "Зарядка")!, { title: "Зарядка утром" });
    const again = await d.imp.planImport(bot());
    expect(again.changes).toEqual([]);
    expect(again.skipped).toBe(4);
    const more = bot();
    more.tasks.push({ id: 13, title: "Новое", rule: { type: "once", backlog: true }, est: null, created: 6 });
    await d.imp.applyImport(await d.imp.planImport(more));
    expect(d.s().tasks.map((x) => x.title).sort()).toEqual(["Аренда", "Зарядка утром", "Новое"]);
  });

  it("просроченное дело встаёт в свой день, и о нём сказано до копирования", async () => {
    const more = bot();
    const once = (id: number, title: string, date: string, o: object = {}) => ({ id, title, rule: { type: "once" as const, date, allDay: true }, est: null, created: 1, ...o });
    more.tasks.push(once(20, "Подарок", "2020-12-12"), once(21, "Документы", "2020-12-13"), once(22, "Сделано", "2020-12-13", { marks: [{ slot: "1", at: 1 }] }), once(23, "Потом", "2099-01-01"));
    const p = await d.imp.planImport(more);
    const day = Date.parse("2020-12-12") / 86_400_000;
    expect(p.late).toEqual([{ title: "Документы", day: day + 1 }, { title: "Подарок", day }]);
    await d.imp.applyImport(p);
    expect(buildDay(d.s().tasks, d.s().marks, day, day + 1, "Europe/Luxembourg").allDay.map((l) => l.task.title)).toEqual(["Подарок"]);
    // Повторный импорт о них уже не говорит
    expect((await d.imp.planImport(more)).late).toEqual([]);
  });

  it("несделанное сегодня утром после импорта остаётся в списке", async () => {
    const more = bot();
    const now = Date.parse("2026-12-13T12:00:00Z");
    more.tasks.push({ id: 30, title: "Таблетки", rule: { type: "daily", every: 1, times: ["08:00"] }, est: null, created: now });
    await d.imp.applyImport(await d.imp.planImport(more));
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const day = Date.parse("2026-12-13") / 86_400_000;
    expect(buildDay(d.s().tasks, d.s().marks, day, day, tz).timed.map((l) => l.task.title)).toContain("Таблетки");
    expect(buildDay(d.s().tasks, d.s().marks, day - 1, day, tz).timed).toEqual([]);
  });

  it("дело, заведённое здесь вручную, не повторяется", async () => {
    await d.act.addTask("батарейки", { backlog: true, type: "once" });
    expect(await d.imp.planImport(bot())).toMatchObject({ tasks: 2, skipped: 1 });
  });

  it("неверный код и нет связи — понятные сообщения", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 404 }));
    await expect(d.imp.fetchFromBot("ABCD-EFGH-JKMN")).rejects.toThrow("одноразовый");
    vi.stubGlobal("fetch", async () => { throw new TypeError(); });
    await expect(d.imp.fetchFromBot("ABCD-EFGH-JKMN")).rejects.toThrow("Нет связи");
    vi.unstubAllGlobals();
  });
});
