import { expect, it } from "vitest";
import { estimateTotal, finishAt, nextEstimate } from "../src/core/estimate";

it("оценка переключается по кругу и не проходит через «жду»", () => {
  const seen: (number | null)[] = [null];
  do seen.push(nextEstimate(seen.at(-1))); while (seen.at(-1) !== null && seen.length < 10);
  expect(seen).toEqual([null, 15, 30, 60, 120, 240, null]);
  // После «жду» — с начала; своё число из старых записей не застревает
  expect(nextEstimate(0)).toBe(15);
  expect(nextEstimate(45)).toBe(60);
  expect(nextEstimate(600)).toBeNull();
});

it("во сколько закончатся дела", () => {
  const at = (now: string, ...lines: [est: number | null, time?: string][]) => {
    const min = (x: string) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3));
    return finishAt(lines.map(([est, time]) => ({ min: time ? min(time) : null, task: { est } })), min(now));
  };
  expect(at("16:10", [120], [60, "15:00"], [30])).toBe(19 * 60 + 40);
  // Созвон в 20:00 раньше не закончится, и без оценки тоже; «жду» ни на что не влияет
  expect(at("16:10", [60, "20:00"])).toBe(21 * 60);
  expect(at("16:10", [30], [null, "20:00"])).toBe(20 * 60);
  expect(at("16:10", [30], [0, "20:00"], [0])).toBe(16 * 60 + 40);
  // За полночь; больше суток — не показываем
  expect(at("22:40", [120])).toBe(40);
  expect(at("12:00", ...Array<[number]>(6).fill([240]))).toBeUndefined();
  expect(estimateTotal([120, 90], "19:40")).toBe("3 ч 30 м · до 19:40");
  expect(estimateTotal([120, 90, null], "19:40")).toBe("3 ч 30 м · до 19:40 + ?");
  expect(estimateTotal([null], "19:40")).toBe("");
});
