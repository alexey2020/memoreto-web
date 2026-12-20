import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { FEATURES, Visits, type History } from "../worker/visits";

const SITE = "https://my.memoreto.me";
let sums: Map<string, unknown>;
let env: never;
let visits: Visits;
beforeEach(() => {
  sums = new Map();
  visits = new Visits({ storage: { get: async <T,>(k: string) => sums.get(k) as T | undefined, put: async (e) => Object.entries(e).forEach(([k, v]) => sums.set(k, v)) } });
  env = { VISITS: { idFromName: (n: string) => n, get: () => visits } } as never;
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const post = (body: unknown, origin = SITE) => worker.fetch(new Request(`${SITE}/api/used`, { method: "POST", headers: { Origin: origin }, body: JSON.stringify(body) }), env);

describe("счётчик функций: сервер", () => {
  it("хранит только суммы за неделю и месяц, лишнее и незнакомое не записывает", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-31T12:00Z"), toFake: ["Date"] });
    await post({ f: "backlog", week: true, month: true, device: "СЕКРЕТ" });
    await post({ f: "backlog", week: true, month: true });
    for (const f of ["СЕКРЕТ", "constructor", 5, undefined]) expect((await post({ f, week: true })).status).toBe(400);
    expect((await post({ f: "notes", week: true }, "https://evil.example")).status).toBe(403);
    expect([...sums]).toEqual([["f backlog w 2026-12-28", 2], ["f backlog m 2026-12", 2]]);
    vi.setSystemTime(Date.parse("2027-01-01T12:00Z"));
    await post({ f: "backlog", week: false, month: true });
    const { features } = (await (await visits.fetch(new Request("https://visits/history"))).json()) as History;
    expect(features).toHaveLength(FEATURES.length);
    expect(features[0]).toEqual({ id: "backlog", week: 2, month: 1, prevMonth: 2 });
  });
});

describe("счётчик функций: устройство", () => {
  let store: typeof import("../src/core/store");
  let act: typeof import("../src/core/actions");
  let usage: typeof import("../src/core/usage");
  let sent: { url: string; body: Record<string, unknown> }[];
  let online: boolean;
  const s = () => store.getSnapshot();
  const settle = () => new Promise((r) => setTimeout(r, 30));
  const names = () => sent.filter((x) => x.url === "/api/used").map((x) => x.body.f);
  const backlog = { type: "once", backlog: true } as const;
  async function open() {
    vi.resetModules();
    store = await import("../src/core/store");
    act = await import("../src/core/actions");
    usage = await import("../src/core/usage");
    await store.start();
    usage.watchUsage();
    await settle();
  }
  beforeEach(async () => {
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("indexedDB", new IDBFactory());
    vi.stubGlobal("navigator", { languages: ["ru"], onLine: true });
    vi.stubGlobal("document", { hidden: false, addEventListener: () => {} });
    sent = [];
    online = true;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (!online) throw new TypeError("нет сети");
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return worker.fetch(new Request(SITE + url, { ...init, headers: { Origin: SITE } }), env);
    });
    await open();
  });

  it("пока открыта первая подсказка, не уходит ничего; ни выключатели, ни первое дело её не закрывают", async () => {
    await usage.setStats(false);
    await usage.setStats(true);
    await act.addTask("А", { type: "once", date: "2026-12-20", allDay: true });
    await settle();
    expect(s().hints).toContain("day");
    expect(sent).toEqual([]);
    await store.setHint("day", false);
    await settle();
    expect(sent).toEqual([{ url: "/api/visit", body: { week: true, month: true } }]);
  });
  it("каждая функция — отдельно и один раз, без текста дела; после перезагрузки не повторяется", async () => {
    await store.setHint("day", false);
    await act.addTasks([{ title: "СЕКРЕТ", rule: backlog }, { title: "Б", rule: { type: "daily", every: 1, times: ["09:00"] } }]);
    await act.editTask(s().tasks[0], { est: 15 });
    await act.addNote("СЕКРЕТ");
    await settle();
    expect(names().sort()).toEqual(["backlog", "estimate", "many", "notes", "repeat"]);
    for (const x of sent) expect(Object.keys(x.body).filter((k) => !["f", "week", "month"].includes(k))).toEqual([]);
    expect(JSON.stringify([...sums])).not.toMatch(/СЕКРЕТ/);
    const n = sent.length;
    await open();
    await act.addTask("В", backlog);
    await settle();
    expect(sent).toHaveLength(n);
  });
  it("отметка считается за функции дела; выключили — не уходит ничего, даже посещение", async () => {
    await usage.setStats(false);
    await store.setHint("day", false);
    await act.addTask("А", backlog);
    await act.toggle({ task: s().tasks[0], slot: "1" });
    await settle();
    expect(sent).toEqual([]);
    await usage.setStats(true);
    await act.toggle({ task: s().tasks[0], slot: "1" });
    await act.toggle({ task: s().tasks[0], slot: "1" });
    await settle();
    expect(names()).toContain("backlog");
    expect(sent[0].url).toBe("/api/visit");
  });
  it("без сети не теряется: посчитается в следующий раз", async () => {
    await store.setHint("day", false);
    online = false;
    await act.addTask("А", backlog);
    await settle();
    online = true;
    await act.addTask("Б", backlog);
    await settle();
    expect(names()).toEqual(["backlog"]);
  });
  it("все функции известны серверу", () => {
    const all: Record<import("../src/core/usage").Feature, 1> = { backlog: 1, week: 1, repeat: 1, nag: 1, estimate: 1, many: 1, notes: 1, cats: 1, bell: 1, sync: 1, ring: 1, import: 1, goals: 1 };
    expect(Object.keys(all).sort()).toEqual([...FEATURES].sort());
  });
});
