import { expect, it, vi } from "vitest";

vi.stubGlobal("matchMedia", () => ({ matches: false }));
const { addKey } = await import("../src/keys");
const press = (mods: Partial<Record<"shiftKey" | "ctrlKey" | "metaKey" | "altKey" | "isComposing", boolean>> = {}, key = "Enter") =>
  addKey({ key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, ...mods });

it("Enter в поле нового дела: добавить, Shift — добавить и раскрыть, Ctrl или Cmd — новая строка", () => {
  expect(press()).toBe("add");
  expect(press({ shiftKey: true })).toBe("open");
  expect(press({ ctrlKey: true })).toBe("line");
  expect(press({ metaKey: true })).toBe("line");
  // Набор иероглифов ещё не закончен, Alt и прочие сочетания — не наше дело
  expect(press({ isComposing: true })).toBe(null);
  expect(press({ altKey: true })).toBe(null);
  expect(press({ ctrlKey: true, shiftKey: true })).toBe(null);
  expect(press({}, "a")).toBe(null);
});
