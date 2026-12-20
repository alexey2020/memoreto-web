/** Дневной лимит отзывов */
import { expect, it } from "vitest";
import { home, Ration } from "../worker/ration";

function make() {
  const data = new Map<string, unknown>();
  const s = { alarm: 0, data };
  const ration = new Ration({ storage: {
    get: async <T,>(k: string) => data.get(k) as T | undefined,
    put: async (e) => Object.entries(e).forEach(([k, v]) => data.set(k, v)),
    setAlarm: async (x) => void (s.alarm = x),
    deleteAll: async () => data.clear(),
  } });
  return { s, ration, come: async (ip: string, query = "?person=3&day=5") => (await ration.fetch(new Request(`https://ration/${query}`, { method: "POST", body: ip }))).status };
}

it("лимиты: на адрес и на всех; без указанного лимита — отказ", async () => {
  const { come } = make();
  for (let i = 0; i < 3; i++) expect(await come("1.2.3.4")).toBe(204);
  expect(await come("1.2.3.4")).toBe(429);
  expect([await come("5.6.7.8"), await come("5.6.7.9")]).toEqual([204, 204]);
  expect(await come("9.9.9.9")).toBe(429);
  expect(await make().come("1.2.3.4", "")).toBe(429);
});
it("адреса на сервере нет; в полночь стирается всё", async () => {
  const { s, ration, come } = make();
  await come("1.2.3.4");
  expect(JSON.stringify([...s.data])).not.toContain("1.2.3.4");
  expect(s.alarm % 86_400_000).toBe(0);
  await ration.alarm();
  expect(s.data.size).toBe(0);
});
it("IPv6: один дом — один счёт", () => {
  expect(home("2001:db8:1:2:3:4:5:6")).toBe(home("2001:db8:1:2::9"));
  expect(home("2001:db8:1:3::9")).not.toBe(home("2001:db8:1:2::9"));
});
