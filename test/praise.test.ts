import { beforeEach, describe, expect, it, vi } from "vitest";

describe("похвала", () => {
  let m: typeof import("../src/core/praise");
  beforeEach(async () => { vi.resetModules(); m = await import("../src/core/praise"); });
  it("выключена — молчит, «всегда» — каждый раз; готовые фразы не повторяются подряд", () => {
    expect(m.shouldPraise("off", () => 0)).toBe(false);
    expect(m.shouldPraise("always", () => 0.99)).toBe(true);
    let prev = "";
    for (let i = 0; i < 300; i++) {
      const x = m.readyPraise();
      expect(x).toBeTruthy();
      expect(x).not.toBe(prev);
      prev = x;
    }
  });
  it("«иногда» — не реже раза в четыре отметки", () => {
    expect([1, 2, 3, 4].map(() => m.shouldPraise("sometimes", () => 0.9))).toEqual([false, false, false, true]);
    expect(m.shouldPraise("sometimes", () => 0.1)).toBe(true);
  });
  it("фраз поровну на всех языках", async () => {
    const [a, b, c] = await Promise.all([import("../src/core/lang/ru"), import("../src/core/lang/en"), import("../src/core/lang/eo")]);
    expect(new Set([a.ru.praise.length, b.en.praise.length, c.eo.praise.length]).size).toBe(1);
  });
});
