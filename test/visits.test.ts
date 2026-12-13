import { afterEach, describe, expect, it, vi } from "vitest";
import { freshVisit } from "../src/core/visit";
import { Visits, type Counts } from "../worker/visits";

afterEach(() => vi.useRealTimers());

describe("счётчик посещений", () => {
  it("устройство само знает, впервые ли оно за неделю и месяц", () => {
    expect(freshVisit(undefined, "2026-12-12")).toEqual({ week: true, month: true });
    expect(freshVisit("2026-12-12", "2026-12-12")).toBeNull();
    expect(freshVisit("2026-12-12", "2026-12-13")).toEqual({ week: false, month: false }); // сб → вс
    expect(freshVisit("2026-12-13", "2026-12-14")).toEqual({ week: true, month: false }); // вс → пн
    expect(freshVisit("2026-12-31", "2027-01-01")).toEqual({ week: false, month: true }); // чт → пт
  });
  it("сервер хранит только суммы", async () => {
    const data = new Map<string, unknown>();
    const v = new Visits({ storage: { get: async <T,>(k: string) => data.get(k) as T | undefined, put: async (e) => Object.entries(e).forEach(([k, x]) => data.set(k, x)) } });
    const come = (day: string, b: object) => (vi.useFakeTimers({ now: Date.parse(`${day}T12:00Z`), toFake: ["Date"] }), v.fetch(new Request("https://x", { method: "POST", body: JSON.stringify(b) })));
    await come("2026-12-31", { week: true, month: true });
    await come("2026-12-31", { week: true, month: true });
    await come("2027-01-01", { week: false, month: true });
    expect(await (await v.fetch(new Request("https://x"))).json()).toEqual({ day: 1, prevDay: 2, week: 2, prevWeek: 0, month: 1, prevMonth: 2 } satisfies Counts);
    expect([...data.keys()].sort()).toEqual(["d 2026-12-31", "d 2027-01-01", "m 2026-12", "m 2027-01", "w 2026-12-28"]);
  });
});
