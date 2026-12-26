import { describe, expect, it } from "vitest";
import { placeOf, stay } from "../src/stay";

describe("раскрытая карточка стоит на месте", () => {
  const lists = { day: ["а", "б", "в"], week: ["г"] };
  it("ушла в другой список — показана на прежнем месте", () => {
    const place = placeOf(lists, "б")!;
    expect(place).toEqual({ at: "day", index: 1 });
    expect(stay({ day: ["а", "в"], week: ["г", "б"] }, "б", place)).toEqual({ day: ["а", "б", "в"], week: ["г"] });
  });
  it("ушла из всех списков, а соседей стало меньше", () => {
    expect(stay({ day: [], week: ["г"] }, "в", { at: "day", index: 2 })).toEqual({ day: ["в"], week: ["г"] });
  });
  it("списка больше нет — ничего не меняем", () => {
    const now = { week: ["г", "б"] };
    expect(stay(now, "б", { at: "day", index: 1 })).toBe(now);
  });
});
