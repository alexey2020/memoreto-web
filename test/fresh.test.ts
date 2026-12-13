import { expect, test } from "vitest";
import { nextLine, type Marks } from "../src/core/day";
import { parseDate, type Rule } from "../src/core/schedule";

const today = parseDate("2026-12-14")!; // понедельник
const at = (rule: Rule, min = 600, marks: Marks = new Map()) => {
  const { slot, min: m, done } = nextLine({ id: "a", k: "task", title: "Дело", rule, est: null, created: 0 }, marks, today, min);
  return [slot, m, done];
};

test("карточка нового дела: ближайшее срабатывание на любом дне", () => {
  expect(at({ type: "once", date: "2026-12-18", times: ["15:00"] })).toEqual(["1", 900, false]);
  expect(at({ type: "once", backlog: true })).toEqual(["1", null, false]);
  expect(at({ type: "once", date: "2026-12-14", week: true })).toEqual(["1", null, false]);
  expect(at({ type: "daily", every: 1, times: ["09:00", "20:00"] })).toEqual(["2026-12-14 20:00", 1200, false]);
  expect(at({ type: "daily", every: 1, times: ["09:00"] })).toEqual(["2026-12-15 09:00", 540, false]);
  expect(at({ type: "weekly", days: [3], allDay: true })).toEqual(["2026-12-16", null, false]);
  // Кончилось раньше, чем началось: карточка всё равно открывается
  expect(at({ type: "daily", every: 1, times: ["09:00"], end: "2026-12-01" })).toEqual(["2026-12-14 09:00", 540, false]);
  expect(at({ type: "once", date: "2026-12-14", allDay: true }, 600, new Map([["a", new Map([["1", {} as never]])]]))).toEqual(["1", null, true]);
});
