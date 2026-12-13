import { IDBFactory } from "fake-indexeddb";
import { expect, it, vi } from "vitest";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "my.memoreto.me" });
vi.stubGlobal("BroadcastChannel", undefined);

async function device() {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  const store = await import("../src/core/store");
  const act = await import("../src/core/actions");
  await store.start();
  return { store, act, s: () => store.getSnapshot() };
}
const evil = `</script><img src=x onerror="alert(1)"> & "кавычки"`;

it("открытая копия: читается без программы и восстанавливается без кода", async () => {
  const a = await device();
  await a.act.saveCategory("c".repeat(32), "Дом", "#e5484d");
  await a.act.addTask("Врач", { type: "once", date: "2026-12-18", times: ["15:00"] }, "c".repeat(32));
  await a.act.addTask(evil, { type: "once", date: "2026-12-18", allDay: true });
  await a.act.addTask("Зарядка", { type: "daily", every: 1, times: ["07:00"] });
  await a.act.addTask("Неделя", { type: "once", date: "2026-12-14", week: true });
  await a.act.addTask("Когда-то", { type: "once", backlog: true });
  await a.act.addTask("Сделанное", { type: "once", date: "2026-12-10", allDay: true });
  await a.act.addTask("Удалённое", { type: "once", backlog: true });
  const t = (title: string) => a.s().tasks.find((x) => x.title === title)!;
  await a.act.editTask(t("Врач"), { star: true, est: 60, note: "Взять\nснимки" });
  await a.act.toggle({ task: t("Сделанное"), slot: "1" });
  await a.act.toggle({ task: t("Зарядка"), slot: "2026-12-13 07:00" });
  await a.act.removeTask(t("Удалённое"));
  await a.act.addShop(["Молоко"]);
  await a.store.write([["00000000000000000000000000000002", { k: "ring", link: "СЕКРЕТ", pub: "p", priv: "СЕКРЕТ", notify: true }]]);

  const html = await a.store.makeBackup();
  const seen = html.replace(/<script[\s\S]*<\/script>/, "").replace(/<style>[\s\S]*<\/style>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  expect(seen).toContain("18 декабря 2026");
  expect(seen).toContain("★ Врач 15:00 · Дом · 1ч Взять снимки");
  expect(seen).toContain("На неделе 14–20 декабря Неделя");
  expect(seen).toContain("Зарядка Ежедневно в 07:00");
  expect(seen).toContain("Бэклог Когда-то");
  expect(seen).toContain("Покупки Молоко");
  expect(seen).toMatch(/Готово Сделанное/);
  // Ни чужих тегов, ни секретов
  expect(html).not.toContain("<img");
  expect(html.match(/<\/script>/g)).toHaveLength(1);
  expect(html).not.toContain("СЕКРЕТ");
  expect(html).not.toContain("Удалённое");
  expect(html.replace(/[^0-9A-Z]/g, "")).not.toContain(a.store.accessCode().replaceAll("-", ""));

  const view = (d: typeof a) => ({ tasks: d.s().tasks, marks: d.s().marks, cats: d.s().cats, shop: d.s().shop });
  const was = structuredClone(view(a));
  const b = await device();
  await b.act.addTask("Здешнее", { type: "once", backlog: true });
  const code = b.store.accessCode();
  expect(await b.store.restoreBackup(html)).toBe(6);
  expect(view(b)).toEqual(was);
  expect(b.store.accessCode()).not.toBe(code);
  // И после перезапуска страницы
  await b.store.start();
  expect(view(b)).toEqual(was);
});

it("испорченный файл ничего не меняет", async () => {
  const a = await device();
  await a.act.addTask("Дело", { type: "once", backlog: true });
  const html = await a.store.makeBackup();
  for (const bad of ["", "{}", html.replace('"backlog": true', '"date": "ой"'), html.replace('"title": "Дело"', '"title": 5')]) {
    await expect(a.store.restoreBackup(bad)).rejects.toThrow("Это не файл");
  }
  expect(a.s().tasks).toHaveLength(1);
});
