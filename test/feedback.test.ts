import { afterEach, expect, test, vi } from "vitest";
import { fit } from "../src/core/feedback";
import { LETTERS, letterText, MAX_BODY, readLetter } from "../worker/feedback";
import worker from "../worker/index";
import { Ration } from "../worker/ration";

const SITE = "https://my.memoreto.me";
const jpeg = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2])], { type: "image/jpeg" });
const form = (o: Record<string, string> = {}, shots: Blob[] = []) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ text: "Не работает <b>плюс</b>", contact: "", lang: "ru", version: "1797159534430", ...o })) f.set(k, v);
  for (const s of shots) f.append("shot", s, "x.jpg");
  return f;
};
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function server(answer: (method: string) => Response = () => Response.json({ ok: true }), env: object = { FEEDBACK_TOKEN: "1:SECRET", FEEDBACK_CHAT: "42" }) {
  const data = new Map<string, unknown>();
  const ration = new Ration({ storage: { get: async (k: string) => data.get(k), put: async (o: object) => { for (const [k, v] of Object.entries(o)) data.set(k, v); }, setAlarm: async () => {}, deleteAll: async () => data.clear() } } as never);
  const sent: { method: string; body: FormData }[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const method = url.split("/").at(-1)!;
    sent.push({ method, body: init.body as FormData });
    return answer(method);
  });
  const call = async (f: FormData, { origin = SITE, size }: { origin?: string; size?: string } = {}) => {
    const req = new Request(`${SITE}/api/feedback`, { method: "POST", body: f });
    const body = await req.arrayBuffer();
    return worker.fetch(new Request(req.url, { method: "POST", body, headers: { "Content-Type": req.headers.get("Content-Type")!, Origin: origin, "Content-Length": size ?? String(body.byteLength), "CF-Connecting-IP": "1.2.3.4" } }), { ...env, RATION: { idFromName: (n: string) => n, get: () => ration } } as never);
  };
  return { call, sent, data };
}

test("текст уходит автору как есть, без разметки, с контактом", async () => {
  const { call, sent } = server();
  expect(await (await call(form({ contact: " @anna \n Signal " }))).json()).toEqual({ shots: true });
  expect(sent.map((x) => x.method)).toEqual(["sendMessage"]);
  expect(sent[0].body.get("chat_id")).toBe("42");
  expect(sent[0].body.get("parse_mode")).toBeNull();
  expect(sent[0].body.get("text")).toBe("💬 Отзыв из веб-версии\n\nНе работает <b>плюс</b>\n\nКак связаться: @anna Signal\nязык ru, версия 2026-12-13 10:58 UTC");
});

test("один скриншот — фото, несколько — альбом", async () => {
  const { call, sent } = server();
  await call(form({}, [jpeg()]));
  await call(form({ text: "" }, [jpeg(), jpeg()]));
  expect(sent.map((x) => x.method)).toEqual(["sendMessage", "sendPhoto", "sendMessage", "sendMediaGroup"]);
  expect(JSON.parse(String(sent[3].body.get("media")))).toEqual([{ type: "photo", media: "attach://shot0" }, { type: "photo", media: "attach://shot1" }]);
  expect(sent[3].body.get("shot1")).toBeInstanceOf(Blob);
  expect(sent[2].body.get("text")).toContain("без текста");
});

test("лишнее и чужое не принимаем", async () => {
  expect(await readLetter(form({ text: " " }))).toBeNull();
  expect(await readLetter(form({ text: "я".repeat(3001) }))).toBeNull();
  expect(await readLetter(form({ contact: "я".repeat(201) }))).toBeNull();
  expect(await readLetter(form({}, Array.from({ length: 6 }, jpeg)))).toBeNull();
  expect(await readLetter(form({}, [new Blob(["<svg/>"], { type: "image/jpeg" })]))).toBeNull();
  expect(letterText({ text: "А", contact: "", about: "", shots: [] }, true)).toContain("с тестовой версии");
  expect(letterText((await readLetter(form({ lang: "x\ny", version: "1e99" })))!)).toContain("Контакт не оставили.\nязык ?, версия ? UTC");
  const { call, sent } = server();
  expect((await call(form(), { origin: "https://evil.example" })).status).toBe(403);
  expect((await call(form(), { size: String(MAX_BODY + 1) })).status).toBe(413);
  expect((await call(form({ text: "" }))).status).toBe(400);
  expect(sent).toEqual([]);
  expect((await server(undefined, {}).call(form())).status).toBe(503);
});

test("сбой: текст не дошёл — ошибка, только скриншоты — так и говорим; ни текста, ни токена в журнале", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await server(() => new Response(null, { status: 500 })).call(form())).status).toBe(502);
  expect((await server(() => { throw new Error("https://api.telegram.org/bot1:SECRET/"); }).call(form())).status).toBe(502);
  expect(await (await server((m) => new Response(null, { status: m === "sendPhoto" ? 400 : 200 })).call(form({}, [jpeg()]))).json()).toEqual({ shots: false });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/SECRET|плюс/);
});

test("дневной лимит, адрес и текст не хранятся", async () => {
  const { call, data } = server();
  for (let i = 0; i < LETTERS.person; i++) expect((await call(form())).status).toBe(200);
  expect((await call(form())).status).toBe(429);
  expect(JSON.stringify([...data])).not.toMatch(/плюс|1\.2\.3\.4/);
});

test("размер скриншота", () => {
  expect(fit(1170, 2532)).toEqual([1170, 2532]);
  expect(fit(5120, 2880)).toEqual([2560, 1440]);
});
