import { expect, test } from "vitest";
import { linkify } from "../src/core/links";

const hrefs = (text: string) => linkify(text).flatMap((x) => x.href ?? []);

test("адреса находятся, знаки после них в ссылку не попадают", () => {
  expect(hrefs("см. https://a.com/x?y=1&z=2#q, потом www.b.org. (http://c.lu/d)")).toEqual(["https://a.com/x?y=1&z=2#q", "https://www.b.org", "http://c.lu/d"]);
  expect(hrefs("https://ru.wikipedia.org/wiki/Ель_(дерево)!")).toEqual(["https://ru.wikipedia.org/wiki/Ель_(дерево)"]);
  expect(hrefs("«https://пример.рф/путь»\nhttps://b.com/")).toEqual(["https://пример.рф/путь", "https://b.com/"]);
  expect(hrefs("HTTPS://A.com http://localhost:8080/x")).toEqual(["HTTPS://A.com", "http://localhost:8080/x"]);
});

test("остальное — просто текст", () => {
  for (const x of ["", "memoreto.me", "awww.мило", "https://", "www.", "www...", "javascript:alert(1)", "https://)", "a@b.com"]) expect(hrefs(x)).toEqual([]);
});

test("куски складываются в исходный текст", () => {
  for (const x of ["", "текст\n\n", " https://a.com, и www.b.org\n", "https://a.com"]) expect(linkify(x).map((p) => p.text).join("")).toBe(x);
});
