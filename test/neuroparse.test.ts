import { beforeEach, expect, test, vi } from "vitest";
import { toParsed } from "../src/core/neuroparse";
import { parseDate } from "../src/core/schedule";
import { calendar, MAX_TEXT, PARSES, readPhrase } from "../worker/parse";

const now = { day: parseDate("2026-12-14")!, min: 12 * 60 }; // понедельник, полдень
const item = (x: object) => ({ title: "Врач", type: "once", date: null, every: null, days: [], times: [], from: null, to: null, step: null, end: null, until_done: false, nag: false, minutes: null, ...x });
const one = (x: object) => toParsed([item(x)], now)[0];

test("ответ превращается в расписания", () => {
  expect(one({ date: "2026-12-18", times: ["15:00"] }).rule).toEqual({ type: "once", date: "2026-12-18", times: ["15:00"] });
  expect(one({ date: "2026-12-18" }).rule).toEqual({ type: "once", date: "2026-12-18", allDay: true });
  expect(one({ type: "weekly", days: [1, 3], times: ["09:00"], end: "2027-03-01" }).rule).toEqual({ type: "weekly", days: [1, 3], times: ["09:00"], end: "2027-03-01" });
  expect(one({ type: "daily", every: 3, times: ["09:00"] }).rule).toEqual({ type: "daily", every: 3, times: ["09:00"], start: "2026-12-14" });
  expect(one({ type: "daily", every: 1, from: "10:00", to: "18:00", step: 120 }).rule).toEqual({ type: "daily", every: 1, interval: { from: "10:00", to: "18:00", every: 120 } });
  expect(one({ type: "monthly", days: [25], until_done: true }).rule).toEqual({ type: "monthly", days: [25], allDay: true, carry: true });
  expect(one({ type: "monthly", date: "2026-12-25", until_done: true }).rule).toEqual({ type: "monthly", days: [25], allDay: true, carry: true, start: "2026-12-25" });
  expect(one({ type: "week" }).rule).toEqual({ type: "once", date: "2026-12-14", week: true });
  expect(one({ type: "backlog" }).rule).toEqual({ type: "once", backlog: true });
});

test("непонятный срок не выдумываем: спросим «когда?»", () => {
  for (const bad of [{ type: "none" }, { date: "2026-12-13" }, { date: "2026-12-14", times: ["11:00"] }, { date: "завтра" }, { type: "weekly", days: [9] }, { type: "x" }, { date: "2026-12-18", times: ["25:00"] }])
    expect(one(bad)).toEqual({ title: "Врач", rule: null });
});

test("оценка — ближайшая из готовых, настойчивость — только у дел со временем", () => {
  expect(one({ date: "2026-12-18", times: ["15:00"], minutes: 50, nag: true })).toMatchObject({ est: 60, nag: true });
  expect(one({ date: "2026-12-18", nag: true })).not.toHaveProperty("nag");
  expect(toParsed([null, 5, item({ title: " " }), item({ title: 7 })], now)).toEqual([]);
  expect(toParsed("нет", now)).toEqual([]);
});

test("календарь для Claude: неделя начинается с понедельника", () => {
  expect(calendar("2026-12-13")).toMatch(/^2026-12-13 Sunday, 2026-12-14 Monday, .*2026-12-27 Sunday\. This week: 2026-12-07\. Next week: 2026-12-14\.$/);
  expect(calendar("2026-12-14")).toMatch(/This week: 2026-12-14\. Next week: 2026-12-21\.$/);
});

const good = { text: " врач в пятницу ", lang: "ru", now: "2026-12-14 12:00", tz: "Europe/Luxembourg" };
test("сервер берёт только известные поля", () => {
  expect(readPhrase({ ...good, tasks: ["тайна"] })).toEqual({ ...good, text: "врач в пятницу" });
  for (const bad of [{ text: "" }, { text: "я".repeat(MAX_TEXT + 1) }, { lang: "de" }, { now: "сейчас" }, { now: "2026-99-99 12:00" }, { tz: "a b\n" }]) expect(readPhrase({ ...good, ...bad })).toBeNull();
  expect(readPhrase(null)).toBeNull();
});

const create = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({ default: class { static APIError = class extends Error {}; messages = { create }; } }));
beforeEach(() => create.mockReset());

test("разбор: свой лимит, только свой сайт, сбой — 502", async () => {
  const { default: worker } = await import("../worker/index");
  const { Ration } = await import("../worker/praise");
  const homes = new Map<string, InstanceType<typeof Ration>>();
  const RATION = {
    idFromName: (n: string) => n,
    get: (n: string) => {
      if (!homes.has(n)) {
        const m = new Map<string, unknown>();
        homes.set(n, new Ration({ storage: { get: async (k: string) => m.get(k), put: async (o: object) => { for (const [k, v] of Object.entries(o)) m.set(k, v); }, setAlarm: async () => {}, deleteAll: async () => m.clear() } } as never));
      }
      return homes.get(n)!;
    },
  };
  const env = { ANTHROPIC_API_KEY: "k", RATION } as never;
  const call = (body: unknown = good, origin = "https://my.memoreto.me", e = env) =>
    worker.fetch(new Request("https://my.memoreto.me/api/parse", { method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "1.2.3.4" }, body: JSON.stringify(body) }), e);
  create.mockResolvedValue({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ items: [item({})] }) }] });
  expect((await call(good, "https://evil.example")).status).toBe(403);
  expect((await call({})).status).toBe(400);
  expect((await call(good, undefined, { RATION } as never)).status).toBe(503);
  expect(create).not.toHaveBeenCalled();
  const ok = await call();
  expect(ok.headers.get("Cache-Control")).toBe("no-store");
  expect(((await ok.json()) as { items: unknown[] }).items).toHaveLength(1);
  create.mockResolvedValueOnce({ stop_reason: "max_tokens", content: [] });
  expect((await call()).status).toBe(502);
  for (let i = 2; i < PARSES.person; i++) expect((await call()).status).toBe(200);
  expect((await call()).status).toBe(429);
  expect([...homes.keys()]).toEqual(["parse"]);
});
