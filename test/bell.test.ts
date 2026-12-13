import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Bell, MAX_TIMES } from "../worker/bell";
import { allowedEndpoint, publicKey } from "../worker/push";
import worker from "../worker/index";

const T0 = Date.UTC(2026, 11, 12, 8);
const MIN = 60_000;
const APPLE = "https://web.push.apple.com/abc";
let jwk = "";
let sent: { url: string; headers: Record<string, string>; body: unknown }[] = [];
let status = 201;

function make() {
  const data = new Map<string, unknown>();
  const s = { alarm: null as number | null, data };
  const bell = new Bell({ storage: {
    get: async <T,>(k: string) => data.get(k) as T | undefined,
    put: async (e) => Object.entries(e).forEach(([k, v]) => data.set(k, v)),
    setAlarm: async (t) => void (s.alarm = t),
    deleteAlarm: async () => void (s.alarm = null),
    deleteAll: async () => data.clear(),
  } }, { VAPID_KEY: jwk });
  return { s, bell, put: (times: unknown, endpoint: unknown = APPLE) => bell.fetch(new Request("https://x/api/bell", { method: "PUT", body: JSON.stringify({ endpoint, times }) })) };
}

beforeEach(async () => {
  const { privateKey } = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  jwk = JSON.stringify(await crypto.subtle.exportKey("jwk", privateKey));
  sent = [];
  status = 201;
  vi.useFakeTimers({ now: T0, toFake: ["Date"] });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => (sent.push({ url, headers: init.headers as Record<string, string>, body: init.body }), new Response(null, { status })));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("звонок", () => {
  it("будит по очереди, без содержимого, с верной подписью", async () => {
    const { s, bell, put } = make();
    expect((await put([T0 + 20 * MIN, T0 + 10 * MIN, T0 - MIN])).status).toBe(200);
    expect(s.alarm).toBe(T0 + 10 * MIN);
    vi.setSystemTime(T0 + 10 * MIN);
    await bell.alarm();
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toBeUndefined();
    expect(s.alarm).toBe(T0 + 20 * MIN);

    const [, t, k] = /^vapid t=(.+), k=(.+)$/.exec(sent[0].headers.Authorization)!;
    expect(k).toBe(publicKey(jwk));
    const [h, p, sig] = t.split(".");
    const bytes = (x: string) => Uint8Array.from(atob(x.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey("raw", bytes(k), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, bytes(sig), new TextEncoder().encode(`${h}.${p}`))).toBe(true);
    expect(JSON.parse(atob(p)).aud).toBe("https://web.push.apple.com");
  });
  it("сбой службы — повтор, а следующие моменты не теряются", async () => {
    const { s, bell, put } = make();
    await put([T0 + MIN, T0 + 60 * MIN]);
    status = 503;
    vi.setSystemTime(T0 + MIN);
    await bell.alarm();
    expect(s.alarm).toBe(T0 + MIN + 30_000);
    for (let i = 0; i < 4; i++) { vi.setSystemTime(s.alarm!); await bell.alarm(); }
    expect(s.alarm).toBe(T0 + 60 * MIN);
  });
  it("подписки больше нет — всё забываем; выключение тоже стирает", async () => {
    const { s, bell, put } = make();
    await put([T0 + MIN]);
    status = 410;
    vi.setSystemTime(T0 + MIN);
    await bell.alarm();
    expect(s.alarm).toBe(T0 + MIN + 30_000); // одному ответу не верим
    for (let i = 0; i < 4; i++) { vi.setSystemTime(s.alarm!); await bell.alarm(); }
    expect([s.data.size, s.alarm]).toEqual([0, null]);
    status = 201;
    await put([Date.now() + 5 * MIN]);
    await bell.fetch(new Request("https://x/api/bell", { method: "DELETE" }));
    expect([s.data.size, s.alarm]).toEqual([0, null]);
  });
  it("новый список не теряет сигнал, который вот-вот уйдёт", async () => {
    const { s, put } = make();
    await put([T0 + MIN]);
    vi.setSystemTime(T0 + MIN + 500);
    await put([T0 + 9 * MIN]);
    expect(s.data.get("times")).toEqual([T0 + MIN, T0 + 9 * MIN]);
  });
  it("чужие адреса и лишнее не принимает", async () => {
    const { put } = make();
    expect((await put([T0 + MIN], "https://evil.example/x")).status).toBe(400);
    expect((await put(["завтра"])).status).toBe(400);
    expect((await put(Array.from({ length: MAX_TIMES + 1 }, (_, i) => T0 + i * MIN))).status).toBe(400);
    expect((await put([T0 + 400 * 86_400_000])).status).toBe(400);
    expect(allowedEndpoint("https://web.push.apple.com.evil.example/x")).toBe(false);
    expect(allowedEndpoint("http://web.push.apple.com/x")).toBe(false);
    expect(allowedEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
  });
  it("без секрета устройства и с чужого сайта — отказ", async () => {
    const env = { VAPID_KEY: jwk, ASSETS: {}, BELL: { idFromName: (n: string) => n, get: () => ({ fetch: async () => new Response("ok") }) } } as never;
    const call = (h: Record<string, string>) => worker.fetch(new Request("https://my.memoreto.me/api/bell", { method: "PUT", headers: h, body: "{}" }), env);
    const token = `Bearer ${"a".repeat(64)}`;
    expect((await call({ Authorization: token, Origin: "https://evil.example" })).status).toBe(403);
    expect((await call({ Origin: "https://my.memoreto.me" })).status).toBe(401);
    expect((await call({ Authorization: token, Origin: "https://my.memoreto.me" })).status).toBe(200);
  });
});
