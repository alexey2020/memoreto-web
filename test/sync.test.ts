// node:sqlite заменяет хранилище Cloudflare
import { createRequire } from "node:module";
import { IDBFactory } from "fake-indexeddb";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { merge } from "../src/core/merge";
import type { Data } from "../src/core/types";
import { Bell } from "../worker/bell";
import worker from "../worker/index";
import { Link } from "../worker/ring";
import { Space } from "../worker/space";

// vite не знает node:sqlite, поэтому через require
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: new (p: string) => { prepare(q: string): { all(...a: unknown[]): Record<string, unknown>[] }; exec(q: string): void } };
const SITE = "https://my.memoreto.me";

describe("объединение правок", () => {
  const t = (p: object): Data => ({ k: "task", title: "Банк", rule: { type: "once", backlog: true }, est: null, created: 1, ...p }) as Data;
  const m = (base: Data | null, a: Data, b: Data, at = [2, 1]) => {
    const one = merge(base, { data: a, at: at[0] }, { data: b, at: at[1] });
    const two = merge(base, { data: b, at: at[1] }, { data: a, at: at[0] });
    expect(two).toEqual(one); // оба устройства решают одинаково
    return one;
  };
  it("разные поля сохраняются оба, одно поле — поздняя правка", () => {
    expect(m(t({}), t({ title: "Банк, карта" }), t({ est: 30 }))).toEqual(t({ title: "Банк, карта", est: 30 }));
    expect(m(t({}), t({ title: "А" }), t({ title: "Б" }))).toMatchObject({ title: "А" });
    expect(m(t({}), t({ title: "А" }), t({ title: "Б" }), [5, 5])).toMatchObject({ title: "Б" });
  });
  it("настройки двух новых устройств складываются: выключенное не включается само", () => {
    expect(m(null, { k: "set", neuro: ["praise"] }, { k: "set", stats: false, morning: 540 })).toEqual({ k: "set", neuro: ["praise"], stats: false, morning: 540 });
  });
  it("поле убрали — оно не возвращается", () => {
    expect(m(t({ note: "x", cat: "c" }), t({ cat: "c" }), t({ note: "x", cat: "d" }))).toEqual(t({ cat: "d" }));
  });
  it("удаление против правки — остаётся; против нетронутого — удаляется", () => {
    expect(m(t({}), { k: "gone" }, t({ est: 30 }))).toEqual(t({ est: 30 }));
    expect(m(t({}), { k: "gone" }, t({}))).toEqual({ k: "gone" });
  });
});

// ---------- Сервер в памяти и «устройства» — отдельные копии программы со своим хранилищем ----------

const spaces = new Map<string, { space: Space; kv: Map<string, unknown>; db: InstanceType<typeof DatabaseSync> }>();
const bells = new Map<string, { bell: Bell; kv: Map<string, unknown> }>();
const traffic: string[] = [];
let online = true;
/** Запрос дошёл, а ответ потерялся */
let loseReply = 0;

const kvOf = (kv: Map<string, unknown>) => ({
  get: async <T,>(k: string) => structuredClone(kv.get(k)) as T | undefined,
  put: async (e: Record<string, unknown>) => Object.entries(e).forEach(([k, v]) => kv.set(k, structuredClone(v))),
});
const BELL = {
  idFromName: (n: string) => n,
  get: (id: unknown) => {
    const n = id as string;
    if (!bells.has(n)) {
      const kv = new Map<string, unknown>();
      bells.set(n, { kv, bell: new Bell({ storage: { ...kvOf(kv), setAlarm: async () => {}, deleteAlarm: async () => {}, deleteAll: async () => kv.clear() } }, { VAPID_KEY: "{}" }) });
    }
    return bells.get(n)!.bell;
  },
};
const SPACE = {
  idFromName: (n: string) => n,
  get: (id: unknown) => {
    const n = id as string;
    if (!spaces.has(n)) {
      const kv = new Map<string, unknown>();
      const db = new DatabaseSync(":memory:");
      const space = new Space({
        storage: {
          ...kvOf(kv),
          deleteAll: async () => { kv.clear(); db.exec("DROP TABLE IF EXISTS records; DROP TABLE IF EXISTS mail"); },
          sql: { exec: (q, ...a) => { const rows = db.prepare(q).all(...a); return { toArray: () => rows }; } },
        },
        acceptWebSocket: () => {}, getWebSockets: () => [],
      }, { VAPID_KEY: "{}", BELL });
      spaces.set(n, { space, kv, db });
    }
    return spaces.get(n)!.space;
  },
};
const links = new Map<string, { link: Link; kv: Map<string, unknown> }>();
const LINK = {
  idFromName: (n: string) => n,
  get: (id: unknown) => {
    const n = id as string;
    if (!links.has(n)) { const kv = new Map<string, unknown>(); links.set(n, { kv, link: new Link({ storage: { ...kvOf(kv), deleteAll: async () => kv.clear() } }) }); }
    return links.get(n)!.link;
  },
};
const env = { VAPID_KEY: "{}", BELL, SPACE, LINK, ASSETS: {}, VISITS: {} } as never;

const warn = vi.spyOn(console, "error").mockImplementation(() => {});
afterAll(() => warn.mockRestore());
vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { origin: SITE });
vi.stubGlobal("BroadcastChannel", undefined);
vi.stubGlobal("document", { hidden: true, addEventListener: () => {} });
vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
  if (!online) throw new TypeError("нет сети");
  traffic.push(`${path} ${JSON.stringify(init.headers)} ${init.body ?? ""}`);
  const res = await worker.fetch(new Request(SITE + path, { ...init, headers: { ...(init.headers as object), Origin: SITE } }), env);
  if (loseReply > 0) { loseReply--; throw new TypeError("ответ потерялся"); }
  return res;
});

beforeEach(() => { links.clear(); spaces.clear(); bells.clear(); traffic.length = 0; online = true; loseReply = 0; });

async function device() {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  const store = await import("../src/core/store");
  const act = await import("../src/core/actions");
  const sync = await import("../src/core/sync");
  await store.start();
  expect(store.getSnapshot().status).toBe("ready");
  const s = () => store.getSnapshot();
  return {
    store, act, sync, s,
    add: (title: string) => act.addTask(title, { type: "once", backlog: true }),
    task: (title: string) => s().tasks.find((t) => t.title === title)!,
    titles: () => s().tasks.map((t) => t.title).sort(),
    go: async () => { await sync.syncNow(); },
  };
}
async function pair() {
  const a = await device();
  await a.add("Хлеб");
  await a.sync.enableSync();
  const b = await device();
  await b.sync.joinSync(a.store.accessCode());
  return [a, b] as const;
}

describe("два устройства", () => {
  it("подключение складывает дела, код и тексты на сервер не уходят", async () => {
    const a = await device();
    await a.add("Секретный хлеб");
    await a.sync.enableSync();
    const b = await device();
    await b.add("Молоко");
    await b.sync.joinSync(a.store.accessCode().toLowerCase());
    await a.go();
    expect(b.titles()).toEqual(["Молоко", "Секретный хлеб"]);
    expect(a.titles()).toEqual(b.titles());
    // Статистика — отдельно: в ней только слово из списка, без кода и номера
    const stats = traffic.filter((x) => x.startsWith("/api/used"));
    for (const x of stats) expect(x).toMatch(/^\/api\/used \{"Content-Type":"application\/json"\} \{"f":"[a-z]+","week":true,"month":true\}$/);
    const all = traffic.filter((x) => !stats.includes(x)).join("\n") + JSON.stringify([...spaces.values()].map((x) => [[...x.kv], x.db.prepare("SELECT * FROM records").all()]));
    expect(all).not.toMatch(/Секретный|Молоко|backlog/);
    expect(all).not.toContain(a.store.accessCode());
    expect(all).not.toContain(a.store.accessCode().replaceAll("-", ""));
    // Имя хранилища — хеш: по нему не войти
    const token = /Bearer ([0-9a-f]{64})/.exec(all)![1];
    expect([...spaces.keys()]).not.toContain(token);
  });

  it("правки без сети сходятся, отметка с двух устройств снимается целиком", async () => {
    const [a, b] = await pair();
    online = false;
    await a.act.editTask(a.task("Хлеб"), { title: "Хлеб ржаной" });
    await b.act.editTask(b.task("Хлеб"), { est: 15 });
    await a.act.toggle({ task: a.task("Хлеб ржаной"), slot: "1" });
    await b.act.toggle({ task: b.task("Хлеб"), slot: "1" });
    await a.go();
    expect(a.s().sync?.state).toBe("offline");
    online = true;
    await a.go(); await b.go(); await a.go();
    expect(a.task("Хлеб ржаной").est).toBe(15);
    expect(b.s().tasks).toEqual(a.s().tasks);
    expect(a.s().sync?.state).toBe("ok");
    await a.act.toggle({ task: a.task("Хлеб ржаной"), slot: "1" });
    await a.go(); await b.go();
    expect(b.s().marks.size).toBe(0);
  });

  it("ответ сервера потерялся — ничего не задвоилось и не пропало", async () => {
    const [a, b] = await pair();
    await a.act.editTask(a.task("Хлеб"), { est: 30 });
    loseReply = 1;
    await a.go();
    await a.act.editTask(a.task("Хлеб"), { title: "Хлеб и соль" });
    await a.go(); await b.go();
    expect(b.s().tasks).toEqual(a.s().tasks);
    expect(b.task("Хлеб и соль").est).toBe(30);
  });

  it("неверный код и выключенная синхронизация — понятная ошибка, свои дела целы", async () => {
    const a = await device();
    const b = await device();
    await b.add("Молоко");
    const own = b.store.accessCode();
    await expect(b.sync.joinSync(a.store.accessCode())).rejects.toThrow("ничего нет");
    await expect(b.sync.joinSync("1234")).rejects.toThrow("ошибка");
    expect(b.titles()).toEqual(["Молоко"]);
    expect(b.store.accessCode()).toBe(own);
    expect(b.s().sync?.on ?? false).toBe(false);
  });

  it("смена кода: прежнее хранилище удалено, второе устройство остановилось с делами, новый код подключает", async () => {
    const [a, b] = await pair();
    await b.add("Сыр");
    await b.go();
    const old = a.store.accessCode();
    await a.sync.changeCode();
    expect(a.store.accessCode()).not.toBe(old);
    expect(a.titles()).toEqual(["Сыр", "Хлеб"]);
    await b.go();
    expect(b.s().sync).toMatchObject({ on: false });
    expect(b.s().sync!.error).toContain("код сменили");
    expect(b.titles()).toEqual(["Сыр", "Хлеб"]);
    await expect((await device()).sync.joinSync(old)).rejects.toThrow("ничего нет");
    const c = await device();
    await c.sync.joinSync(a.store.accessCode());
    expect(c.titles()).toEqual(["Сыр", "Хлеб"]);
  });

  it("отключили устройство и снова ввели код — удалённое за это время не воскресает", async () => {
    const [a, b] = await pair();
    await b.sync.leaveSync();
    await a.act.removeTask(a.task("Хлеб"));
    await a.add("Сыр");
    await a.go();
    expect(b.titles()).toEqual(["Хлеб"]);
    await b.sync.joinSync(a.store.accessCode());
    expect(b.titles()).toEqual(["Сыр"]);
  });

  it("отключили устройство и создали код — он действительно новый, прежние дела и кольцо остаются у других", async () => {
    const [a, b] = await pair();
    const ring = await import("../src/core/ring");
    await ring.connectRing();
    await b.go(); await a.go();
    const was = a.store.accessCode();
    await b.sync.leaveSync();
    await b.sync.enableSync();
    expect(b.store.accessCode()).not.toBe(was);
    expect(b.s().ring).toBeNull();
    await b.add("Своё");
    await b.go(); await a.go();
    expect(b.titles()).toEqual(["Своё", "Хлеб"]);
    expect(a.titles()).toEqual(["Хлеб"]);
    const body = new URLSearchParams({ transcription: "сыр" });
    expect((await worker.fetch(new Request(ring.ringUrl(a.s().ring!.link), { method: "POST", body }), env)).status).toBe(200);
    await a.go();
    expect(a.titles()).toEqual(["Сыр", "Хлеб"]);
  });

  it("копию удалили и создали код заново — всё отправляется под новым кодом", async () => {
    const [a, b] = await pair();
    await a.sync.removeCopy();
    expect(a.titles()).toEqual(["Хлеб"]);
    const was = a.store.accessCode();
    await a.sync.enableSync();
    expect(a.store.accessCode()).not.toBe(was);
    await b.go().catch(() => {});
    await b.sync.joinSync(a.store.accessCode());
    await b.add("Сыр");
    await b.go(); await a.go();
    expect(a.titles()).toEqual(["Сыр", "Хлеб"]);
    expect(b.titles()).toEqual(a.titles());
  });

  it("дело с ноутбука попадает в список моментов закрытого телефона", async () => {
    const [a, b] = await pair();
    const token = "b".repeat(64);
    const ENDPOINT = "https://web.push.apple.com/x";
    await BELL.get(token).fetch(new Request("https://x", { method: "PUT", body: JSON.stringify({ endpoint: ENDPOINT, times: [] }) }));
    await b.store.setLocal("bell", { token, morning: 540, last: 0, sent: "", sentAt: 0 });
    await b.go();
    const date = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await a.act.addTask("Врач", { type: "once", date, times: ["10:30"] });
    await a.go();
    const kv = bells.get(token)!.kv;
    expect(kv.get("endpoint")).toBe(ENDPOINT);
    expect(kv.get("times")).toEqual([new Date(`${date}T10:30`).getTime()]);
    await a.act.toggle({ task: a.task("Врач"), slot: "1" });
    await a.go();
    expect(kv.get("times")).toEqual([]);
    await b.sync.leaveSync();
    await a.act.addTask("Аптека", { type: "once", date, times: ["12:00"] });
    await a.go();
    expect(kv.get("times")).toEqual([]);
  });

  it("случайные правки трёх устройств с обрывами сети всегда сходятся", async () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const [a, b] = await pair();
    const c = await device();
    await c.sync.joinSync(a.store.accessCode());
    const all = [a, b, c];
    for (let i = 0; i < 150; i++) {
      const d = all[rnd(3)];
      const t = d.s().tasks[rnd(Math.max(1, d.s().tasks.length))];
      const what = rnd(6);
      if (what === 0 || !t) void d.add(`Дело ${i}`);
      else if (what === 1) void d.act.editTask(t, { title: `Имя ${i}` });
      else if (what === 2) void d.act.editTask(t, { est: i });
      else if (what === 3) void d.act.toggle({ task: t, slot: "1" });
      else if (what === 4 && rnd(3) === 0) void d.act.removeTask(t);
      else {
        online = rnd(5) > 0;
        loseReply = rnd(6) === 0 ? 1 : 0;
        const job = d.go();
        if (t && rnd(2)) void d.act.editTask(t, { note: `Правка на лету ${i}` });
        await job;
        online = true; loseReply = 0;
      }
    }
    for (let i = 0; i < 3; i++) for (const d of all) await d.go();
    const view = (d: typeof a) => ({ tasks: d.s().tasks, marks: [...d.s().marks].map(([k, v]) => [k, [...v]]).sort() });
    expect(view(b)).toEqual(view(a));
    expect(view(c)).toEqual(view(a));
    expect(a.s().tasks.length).toBeGreaterThan(3);
    expect(await a.store.unsent(5)).toEqual([]);
  }, 30_000);
});

describe("кольцо", () => {
  const say = (url: string, text: string, delivery: string, h: Record<string, string> = {}) => {
    const body = new FormData();
    body.set("transcription", text);
    body.set("client", "ring");
    return worker.fetch(new Request(url, { method: "POST", body, headers: { "X-Index-Delivery": delivery, "X-Index-Webhook-Version": "1", ...h } }), env);
  };
  async function ringed() {
    const [a, b] = await pair();
    const ring = await import("../src/core/ring"); // модули последнего устройства, то есть b
    await ring.connectRing();
    await b.go(); await a.go();
    return { a, b, ring, url: ring.ringUrl(b.s().ring!.link) };
  }
  it("сказанное появляется на обоих устройствах один раз, на сервере — только шифр", async () => {
    const { a, b, url } = await ringed();
    expect((await say(url, "купить  батарейки.", "d1")).status).toBe(200);
    const stored = JSON.stringify([...spaces.values()].map((x) => [[...x.kv], x.db.prepare("SELECT * FROM mail").all()])) + JSON.stringify([...links]);
    expect(stored).not.toContain("батарейки");
    expect(stored).not.toContain(a.s().ring!.link);
    expect(stored).not.toContain(a.s().ring!.priv);
    await Promise.all([a.go(), b.go()]);
    await a.go(); await b.go();
    for (const d of [a, b]) {
      expect(d.s().tasks.filter((t) => t.title === "Купить батарейки")).toHaveLength(1);
      expect(d.s().cats.map((c) => c.name)).toEqual(["💍 С кольца"]);
    }
    expect(a.task("Купить батарейки")).toMatchObject({ rule: { backlog: true }, cat: a.s().cats[0].id });
    // Повтор доставки и удалённое дело не возвращаются
    await a.act.removeTask(a.task("Купить батарейки"));
    await a.go();
    expect(await (await say(url, "купить батарейки", "d1")).json()).toMatchObject({ duplicate: true });
    await b.go();
    expect(b.titles()).toEqual(["Хлеб"]);
    expect([...spaces.values()].flatMap((x) => x.db.prepare("SELECT blob FROM mail").all())).toEqual([{ blob: "" }]);
  });
  it("проверка из Pebble будит устройства, даже если о записях просили не сообщать", async () => {
    const { b, ring, url } = await ringed();
    const token = "c".repeat(64);
    await BELL.get(token).fetch(new Request("https://x", { method: "PUT", body: JSON.stringify({ endpoint: "https://web.push.apple.com/y", times: [] }) }));
    await b.store.setLocal("bell", { token, morning: 540, last: 0, sent: "", sentAt: 0 });
    await ring.setRingNotify(false);
    await b.go();
    const wakes: string[] = [];
    const bell = BELL.get(token);
    const was = bell.fetch.bind(bell);
    bell.fetch = async (r: Request) => { wakes.push(`${r.method} ${new URL(r.url).pathname}`); return was(r); };
    await say(url, "дело", "q1");
    expect(wakes).toEqual([]);
    await say(url, "Test", "q2", { "X-Index-Test": "true" });
    expect(wakes).toEqual(["POST /now"]);
  });
  it("проверка не создаёт дело; новая ссылка и отключение закрывают прежнюю", async () => {
    const { a, b, ring, url } = await ringed();
    await say(url, "Test", "t", { "X-Index-Test": "true" });
    await a.go();
    expect(a.s().ringTested).toBeGreaterThan(0);
    expect(a.titles()).toEqual(["Хлеб"]);
    await ring.changeLink();
    await b.go();
    expect((await say(url, "x", "d2")).status).toBe(404);
    const next = ring.ringUrl(b.s().ring!.link);
    expect((await say(next, "сыр", "d3")).status).toBe(200);
    await b.go();
    expect(b.titles()).toEqual(["Сыр", "Хлеб"]);
    await ring.disconnectRing();
    await b.go();
    expect((await say(next, "x", "d4")).status).toBe(404);
  });
  it("смена кода: ссылка прежняя, ключи новые, записи приходят", async () => {
    const { b, url } = await ringed();
    const old = b.s().ring!;
    await b.sync.changeCode();
    expect(b.s().ring!.link).toBe(old.link);
    expect(b.s().ring!.priv).not.toBe(old.priv);
    expect((await say(url, "молоко", "d5")).status).toBe(200);
    await b.go();
    expect(b.titles()).toEqual(["Молоко", "Хлеб"]);
  });
  it("больше 30 записей в час и чужая ссылка — отказ", async () => {
    const { url } = await ringed();
    const codes: number[] = [];
    for (let i = 0; i < 31; i++) codes.push((await say(url, `дело ${i}`, `n${i}`)).status);
    expect(codes.filter((c) => c === 200)).toHaveLength(30);
    expect(codes.at(-1)).toBe(429);
    expect((await say(`${SITE}/ring/${"a".repeat(64)}`, "x", "z")).status).toBe(404);
  });
});

describe("хранилище", () => {
  it("чужой сайт, неверный пропуск и кривые записи — отказ", async () => {
    const call = (h: Record<string, string>, body: object) => worker.fetch(new Request(`${SITE}/api/sync`, { method: "POST", headers: h, body: JSON.stringify(body) }), env);
    const ok = { Origin: SITE, Authorization: `Bearer ${"a".repeat(64)}` };
    const rec = { id: "0".repeat(32), base: 0, rev: 1, at: 1, blob: "AAAA" };
    expect((await call({ ...ok, Origin: "https://evil.example" }, {})).status).toBe(403);
    expect((await call({ Origin: SITE }, {})).status).toBe(401);
    expect((await call(ok, { since: 0, push: [] })).status).toBe(404);
    expect((await call(ok, { since: 0, push: [], create: true })).status).toBe(200);
    expect((await call(ok, { since: 0, push: [{ ...rec, blob: "<script>" }] })).status).toBe(400);
    expect((await call(ok, { since: 0, push: [{ ...rec, blob: "A".repeat(30_000) }] })).status).toBe(400);
    expect((await (await call(ok, { since: 0, push: [rec] })).json())).toMatchObject({ accepted: [rec.id], seq: 1 });
    // Старую версию поверх новой не записать
    expect((await (await call(ok, { since: 1, push: [{ ...rec, blob: "BBBB" }] })).json())).toMatchObject({ accepted: [] });
  });
});

describe("видимый статус", () => {
  it("показывает, сколько осталось отправить, и молчит, когда передавать нечего", async () => {
    const [a, b] = await pair();
    const seen = (d: typeof a) => { const out: (number | null)[] = []; d.store.subscribe(() => { const m = d.s().moving; const x = m && m.left; if (out.at(-1) !== x) out.push(x); }); return out; };
    const wait = () => new Promise((r) => setTimeout(r, 600));
    await wait();
    const sa = seen(a);
    const sb = seen(b);
    await a.store.write(Array.from({ length: 250 }, (_, i): [string, Data] => [a.act.newId(), { k: "shop", title: `П${i}`, bought: false, created: i }]));
    await a.go();
    expect(sa.filter((x) => x !== null)).toEqual([250, 150, 50, 0]);
    expect(a.s().moving).toEqual({ left: 0 }); // мгновенный обмен ещё виден
    await wait();
    expect(a.s().moving).toBeNull();
    await b.go();
    await wait();
    expect(sb).toContain(0);
    expect(b.s().shop).toHaveLength(250);
    sa.length = 0;
    await a.go();
    await wait();
    expect(sa.filter((x) => x !== null)).toEqual([]);
    expect(a.s().sync?.state).toBe("ok");
  });

  it("без связи при повторных попытках не мигает, потом показывает отправку", async () => {
    const [a] = await pair();
    const wait = () => new Promise((r) => setTimeout(r, 600));
    online = false;
    await a.add("Сыр");
    await a.go();
    expect(a.s().sync?.state).toBe("offline");
    await wait();
    await a.go();
    expect(a.s().moving).toBeNull();
    online = true;
    await a.go();
    expect(a.s().moving).toEqual({ left: 0 });
    expect(a.s().sync?.state).toBe("ok");
  });
});

describe("порядок дел", () => {
  const order = (d: { s: () => { tasks: { title: string }[] } }) => d.s().tasks.map((t) => t.title).join("");
  it("переставленное дело стоит там же на другом устройстве, правка названия порядок не сбивает", async () => {
    const [a, b] = await pair();
    for (const t of ["А", "Б", "В"]) await a.store.write([[a.act.newId(), { k: "task", title: t, rule: { type: "once", backlog: true }, est: null, created: 1000 + a.s().tasks.length }]]);
    await a.go();
    await b.go();
    const c = a.s().tasks.find((t) => t.title === "В")!;
    a.act.moveTask(a.s().tasks, c.id, 0);
    await b.act.editTask(b.s().tasks.find((t) => t.title === "В")!, { est: 30 });
    await a.go();
    await b.go();
    await a.go();
    for (const d of [a, b]) {
      expect(order(d)).toBe("ВАБХлеб");
      expect(d.s().tasks[0].est).toBe(30);
    }
  });
});
