import { afterEach, expect, it } from "vitest";
import { useLang } from "../src/core/lang";
import { parseDate } from "../src/core/schedule";
import { shortDate } from "../src/core/words";

afterEach(() => useLang("ru"));
const day = (s: string) => parseDate(s)!;

it("дата на кнопке — коротко, неделя — через границу месяца и года", () => {
  useLang("ru");
  expect(shortDate(day("2026-12-20"))).toBe("20 дек");
  expect(shortDate(day("2026-12-14"), day("2026-12-20"))).toBe("14–20 дек");
  expect(shortDate(day("2026-12-28"), day("2027-01-03"))).toBe("28 дек–3 янв");
  useLang("en");
  expect(shortDate(day("2026-12-14"), day("2026-12-20"))).toBe("14–20 Dec");
  useLang("eo");
  expect(shortDate(day("2026-08-01"))).toBe("1 aŭg");
});
