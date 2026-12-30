import { expect, it } from "vitest";
import { readTime, stepTime } from "../src/core/clockfield";

it("поле времени понимает набранное цифрами", () => {
  const ok: Record<string, string> = { "1830": "18:30", "930": "09:30", "9": "09:00", "18": "18:00", "183": "18:03", "0": "00:00", "0000": "00:00", "18:30": "18:30", "9:5": "09:05", "9:": "09:00", "18.30": "18:30", "18 30": "18:30", " 7:15 ": "07:15", "": "" };
  for (const [typed, time] of Object.entries(ok)) expect([typed, readTime(typed)]).toEqual([typed, time]);
});
it("невозможное время не принимается", () => {
  for (const x of ["27:80", "2780", "24:00", "2400", "25", "1860", "abc", "12345", ":30"]) expect([x, readTime(x)]).toEqual([x, null]);
});
it("стрелки меняют часы или минуты по кругу", () => {
  expect(stepTime("18:30", "h", 1)).toBe("19:30");
  expect(stepTime("23:30", "h", 1)).toBe("00:30");
  expect(stepTime("00:30", "h", -1)).toBe("23:30");
  expect(stepTime("18:59", "m", 1)).toBe("18:00");
  expect(stepTime("18:00", "m", -1)).toBe("18:59");
  expect(stepTime("", "h", 1)).toBe("09:00");
});
