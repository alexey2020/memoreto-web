import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";
import { clean, home, PER_DAY, PER_PERSON, Ration, readAsk } from "../worker/praise";
import { Visits, type History } from "../worker/visits";

const SITE = "https://my.memoreto.me";
const good = { title: "Банк", lang: "ru", part: "morning", streak: 1 };

function server(key: string | undefined, answer: () => Response | Promise<Response>) {
  const data = new Map<string, unknown>();
  const s = { alarm: 0, data, calls: [] as { url: string; body: string }[] };
  const ration = new Ration({ storage: {
    get: async <T,>(k: string) => data.get(k) as T | undefined,
    put: async (e) => Object.entries(e).forEach(([k, v]) => data.set(k, v)),
    setAlarm: async (x) => void (s.alarm = x),
    deleteAll: async () => data.clear(),
  } });
  const sums = new Map<string, unknown>();
  const visits = new Visits({ storage: { get: async <T,>(k: string) => sums.get(k) as T | undefined, put: async (e) => Object.entries(e).forEach(([k, v]) => sums.set(k, v)) } });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => (s.calls.push({ url: String(url), body: String(init.body) }), answer()));
  const env = { ANTHROPIC_API_KEY: key, RATION: { idFromName: (n: string) => n, get: () => ration }, VISITS: { idFromName: (n: string) => n, get: () => visits } } as never;
  const call = (body: unknown, ip = "1.2.3.4", origin = SITE, query = "") => worker.fetch(new Request(`${SITE}/api/praise${query}`, { method: "POST", headers: { Origin: origin, "CF-Connecting-IP": ip }, body: JSON.stringify(body) }), env);
  return { s, call, ration, visits, sums };
}
const says = (text: string, stop_reason = "end_turn") => () => Response.json({ id: "x", type: "message", role: "assistant", model: "m", content: [{ type: "text", text }], stop_reason, usage: {} });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("нейропохвала: сервер", () => {
  it("к Claude уходят только название, язык, время суток и «сколько раз подряд»", async () => {
    const { s, call } = server("k", says("«Банк позади, и голова свободнее.»"));
    const res = await call({ ...good, note: "СЕКРЕТ", streak: 3 });
    expect(await res.json()).toEqual({ text: "Банк позади, и голова свободнее." });
    expect(s.calls).toHaveLength(1);
    expect(new URL(s.calls[0].url).hostname).toBe("api.anthropic.com");
    expect(s.calls[0].body).not.toContain("СЕКРЕТ");
    expect(JSON.parse(s.calls[0].body).messages[0].content).toBe("<task>Банк</task>\nTime of day: morning. Times in a row: 3.");
  });
  it("на сервере не остаётся ни названия дела, ни адреса; в полночь стирается всё", async () => {
    const { s, call, ration } = server("k", says("Отлично."));
    await call(good);
    expect(JSON.stringify([...s.data])).not.toMatch(/Банк|1\.2\.3\.4/);
    expect(s.alarm % 86_400_000).toBe(0);
    await ration.alarm();
    expect(s.data.size).toBe(0);
  });
  it("в статистику идёт только число похвал за день", async () => {
    const { call, visits, sums } = server("k", says("Отлично."));
    await call(good);
    await call(good, "5.6.7.8");
    await call(good, "5.6.7.9", SITE, "?uncounted"); // человек выключил статистику
    expect([...sums]).toEqual([[`p ${new Date().toISOString().slice(0, 10)}`, 2]]);
    const { days } = (await (await visits.fetch(new Request("https://visits/history"))).json()) as History;
    expect(days).toHaveLength(30);
    expect(days.at(-1)).toMatchObject({ devices: 0, praises: 2 });
  });
  it("при ошибке в журнал не попадает текст дела", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { call } = server("k", () => Response.json({ error: { type: "x", message: "Банк" } }, { status: 500 }));
    expect((await call(good)).status).toBe(502);
    expect(log.mock.calls).toEqual([["praise", 500]]);
  });
  it("хвалить не стоит — пустой ответ; оборванный ответ — ошибка", async () => {
    expect(await (await server("k", says("NONE")).call(good)).json()).toEqual({ text: "" });
    expect((await server("k", says("Отли", "max_tokens")).call(good)).status).toBe(502);
  });
  it("лимиты: на адрес и на всех", async () => {
    const { s, call } = server("k", says("Отлично."));
    for (let i = 0; i < PER_PERSON; i++) expect((await call(good)).status).toBe(200);
    expect((await call(good)).status).toBe(429);
    expect((await call(good, "5.6.7.8")).status).toBe(200);
    for (let i = PER_PERSON + 1; i < PER_DAY; i++) await call(good, `10.0.${i}.1`);
    expect((await call(good, "9.9.9.9")).status).toBe(429);
    expect(s.calls).toHaveLength(PER_DAY);
  });
  it("без ключа, с чужого сайта и с мусором — отказ, к Claude ничего не ушло", async () => {
    const { s, call } = server("k", says("Отлично."));
    expect((await call(good, "1.1.1.1", "https://evil.example")).status).toBe(403);
    for (const bad of [null, {}, { ...good, title: " " }, { ...good, title: "я".repeat(301) }, { ...good, lang: "constructor" }, { ...good, part: "x" }, { ...good, streak: 0 }]) expect((await call(bad)).status).toBe(400);
    expect((await server(undefined, says("x")).call(good)).status).toBe(503);
    expect(s.calls).toHaveLength(0);
  });
  it("мелочи", () => {
    expect(readAsk({ ...good, extra: 1 })).toEqual(good);
    expect(clean("я".repeat(201))).toBeNull();
    expect(home("2001:db8:1:2:3:4:5:6")).toBe(home("2001:db8:1:2::9"));
    expect(home("2001:db8:1:3::9")).not.toBe(home("2001:db8:1:2::9"));
  });
});

describe("нейропохвала: устройство", () => {
  let store: typeof import("../src/core/store");
  let act: typeof import("../src/core/actions");
  let neuro: typeof import("../src/core/neuro");
  let sent: { url: string; body: Record<string, unknown> }[];
  let reply: () => Promise<Response>;
  const s = () => store.getSnapshot();
  const line = () => ({ task: s().tasks[0], slot: "1" });
  const settle = () => new Promise((r) => setTimeout(r, 20));
  beforeEach(async () => {
    vi.resetModules();
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("BroadcastChannel", undefined);
    vi.stubGlobal("indexedDB", new IDBFactory());
    vi.stubGlobal("navigator", { languages: ["ru"], onLine: true });
    sent = [];
    reply = async () => Response.json({ text: "Банк позади!" });
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      if (url === "/api/used") return new Response(null, { status: 204 }); // статистика — в usage.test.ts
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return reply();
    });
    store = await import("../src/core/store");
    act = await import("../src/core/actions");
    neuro = await import("../src/core/neuro");
    await store.start();
  });
  it("пока не включили, ничего не уходит", async () => {
    await act.addTask("Банк", { type: "once", backlog: true });
    // Прежняя настройка готовых фраз Claude не включает
    await store.saveShared({ praise: "always" });
    expect(s().praise).toBe("off");
    await act.toggle(line());
    await settle();
    expect(sent).toEqual([]);
    expect(s().notice!.text).toBe("Сделано: Банк");
  });
  it("одна настройка: частота и согласие вместе, нейроразбор не задевает", async () => {
    await neuro.setNeuro(true, ["parse"]);
    expect([s().praise, s().neuro]).toEqual(["off", ["parse"]]);
    await neuro.setPraise("always");
    expect([s().praise, s().neuro]).toEqual(["always", ["praise", "parse"]]);
    await neuro.setPraise("off");
    expect([s().praise, s().neuro]).toEqual(["off", ["parse"]]);
    await neuro.setNeuro(true);
    expect(s().praise).toBe("sometimes");
    // Раньше «выключена» хранилась отдельно от согласия
    await store.saveShared({ praise: "off", neuro: ["praise"] });
    expect(s().praise).toBe("off");
    await neuro.setPraise("sometimes");
    expect(s().praise).toBe("sometimes");
  });
  it("без связи — готовая фраза, к Claude ничего не уходит", async () => {
    await act.addTask("Банк", { type: "once", backlog: true });
    await neuro.setPraise("always");
    vi.stubGlobal("navigator", { languages: ["ru"], onLine: false });
    await act.toggle(line()); await settle();
    expect(sent).toEqual([]);
    expect(s().notice!.soft).toBe(true);
  });
  it("сначала «Сделано», потом похвала на том же месте, и отменить можно", async () => {
    await act.addTask("Банк", { type: "once", backlog: true });
    await act.editTask(s().tasks[0], { note: "СЕКРЕТ" });
    await neuro.setPraise("always");
    void act.toggle(line());
    expect(s().notice!.text).toBe("Сделано: Банк");
    await settle();
    expect(s().notice).toMatchObject({ text: "Банк позади!", soft: true });
    expect(sent).toHaveLength(1);
    expect(Object.keys(sent[0].body).sort()).toEqual(["lang", "part", "streak", "title"]);
    s().notice!.undo!();
    expect(s().marks.get(s().tasks[0].id)?.size ?? 0).toBe(0);
  });
  it("не получилось — готовая фраза; хвалить не стоит — остаётся «Сделано»; строка занята — не мешаем", async () => {
    await act.addTask("Банк", { type: "once", backlog: true });
    await store.saveShared({ praise: "always", neuro: ["praise"] });
    reply = async () => new Response(null, { status: 503 });
    await act.toggle(line()); await settle();
    expect(s().notice!.soft).toBe(true);
    await act.toggle(line());
    reply = async () => Response.json({ text: "" });
    await act.toggle(line()); await settle();
    expect(s().notice!.text).toBe("Сделано: Банк");
    await act.toggle(line());
    reply = async () => Response.json({ text: "Поздно" });
    void act.toggle(line());
    store.setNotice({ text: "Другое" });
    await settle();
    expect(s().notice!.text).toBe("Другое");
  });
  it("сколько раз подряд", async () => {
    const task = { id: "a", k: "task" as const, title: "x", est: null, created: 0, rule: { type: "daily" as const, every: 1, times: ["09:00", "21:00"] } };
    const marks = (...slots: string[]) => new Map([["a", new Map(slots.map((slot) => [slot, { id: slot, k: "mark" as const, task: "a", slot, at: 0 }]))]]);
    const now = "2026-12-13 09:00";
    expect(neuro.streak(task, now, marks(now))).toBe(1);
    expect(neuro.streak(task, now, marks(now, "2026-12-12 21:00", "2026-12-12 09:00", "2026-12-11 09:00"))).toBe(3);
    expect(neuro.streak({ ...task, rule: { type: "once", backlog: true } }, "1", marks("1"))).toBe(1);
  });
  it("приветствие: у нового человека есть, закрыли или добавили дело — нет, и больше не возвращается", async () => {
    expect(s().welcome).toBe(true);
    await act.addTask("Банк", { type: "once", backlog: true });
    expect(s().welcome).toBe(false);
    await act.removeTask(s().tasks[0]);
    expect(s().welcome).toBe(false);
    await store.eraseAll();
    expect(s().welcome).toBe(true);
    await store.closeWelcome();
    expect(s().welcome).toBe(false);
    await store.start();
    expect(s().welcome).toBe(false);
  });
});
