import { describe, expect, it } from "vitest";
import { signs } from "../src/core/day";
import { parseDate, type Rule } from "../src/core/schedule";

const see = (r: Rule, done = false) => Object.entries(signs(r, done, parseDate("2026-12-19")!)).filter(([, on]) => on).map(([k]) => k).join(" ");

describe("значки у названия", () => {
  it("у разового помечено исключение: дело без переноса, пока его день не прошёл", () => {
    expect(see({ type: "once", date: "2026-12-19", allDay: true })).toBe("stays");
    expect(see({ type: "once", date: "2026-12-18", allDay: true })).toBe("");
    expect(see({ type: "once", date: "2026-12-14", week: true })).toBe("");
    expect(see({ type: "once", date: "2026-12-19", allDay: true, carry: true })).toBe("");
    expect(see({ type: "once", date: "2026-12-14", week: true, carry: true })).toBe("");
    expect(see({ type: "once", backlog: true, carry: true })).toBe("");
  });
  it("повторяющееся: повтор, а с флажком ещё и перенос", () => {
    expect(see({ type: "weekly", days: [3], allDay: true })).toBe("again");
    expect(see({ type: "weekly", days: [3], allDay: true, carry: true })).toBe("again onward");
    expect(see({ type: "monthly", days: [1], allDay: true, carry: true })).toBe("again onward");
    expect(see({ type: "daily", every: 2, start: "2026-12-19", allDay: true, carry: true })).toBe("again onward");
  });
  it("ежедневное не переносится: завтра будет свой раз", () => {
    expect(see({ type: "daily", every: 1, allDay: true, carry: true })).toBe("again");
    expect(see({ type: "weekly", days: [1, 2, 3, 4, 5, 6, 7], allDay: true, carry: true })).toBe("again");
  });
  it("у выполненного остаётся только повтор", () => {
    expect(see({ type: "once", date: "2026-12-19", allDay: true, carry: true }, true)).toBe("");
    expect(see({ type: "weekly", days: [3], allDay: true, carry: true }, true)).toBe("again");
  });
});
