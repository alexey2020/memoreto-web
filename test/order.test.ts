import { describe, expect, it } from "vitest";
import { byPlace, reorder } from "../src/core/order";

type T = { id: string; created: number; pos?: number };
const after = (list: T[], changes: [string, number][]) => {
  const m = new Map(changes);
  return list.map((t) => ({ ...t, pos: m.get(t.id) ?? t.pos })).sort(byPlace);
};
const ids = (l: T[]) => l.map((t) => t.id).join("");

describe("порядок дел", () => {
  it("любое дело встаёт на любое место, даже если созданы одновременно", () => {
    for (const step of [0, 0.001, 1, 5000]) {
      const list = [..."абвгд"].map((id, i) => ({ id, created: 1e12 + i * step }));
      for (const t of list) for (let to = 0; to < 5; to++) {
        const want = list.filter((x) => x !== t);
        want.splice(to, 0, t);
        expect(ids(after(list, reorder(list, t.id, to)))).toBe(ids(want));
      }
    }
  });
  it("обычно меняется одна запись, а сотни перестановок в одно место порядок не портят", () => {
    let list: T[] = [..."абвг"].map((id, i) => ({ id, created: 1.8e12 + i * 60_000 }));
    expect(reorder(list, "г", 1)).toHaveLength(1);
    expect(reorder(list, "а", 0)).toEqual([]);
    for (let n = 0; n < 500; n++) {
      const last = list[3];
      const want = [list[0], last, list[1], list[2]];
      list = after(list, reorder(list, last.id, 1));
      expect(ids(list)).toBe(ids(want));
    }
  });
  it("новое дело — в конце", () => {
    const list = [{ id: "а", created: 1, pos: 90 }, { id: "б", created: 50 }];
    expect(ids([...list, { id: "в", created: 100 }].sort(byPlace))).toBe("бав");
  });
});
