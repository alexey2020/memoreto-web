import { afterEach, describe, expect, it } from "vitest";
import { whenText } from "../src/core/actions";
import { buildDay } from "../src/core/day";
import { useLang } from "../src/core/lang";
import { firstDay, parsePhrase } from "../src/core/parse";
import { fmtDay, localToUtc, matchesDay, nextFire, parseDate, type Rule } from "../src/core/schedule";
import type { Task, WithId } from "../src/core/types";

const TZ = "Europe/Luxembourg";
const d = (s: string) => parseDate(s)!;
const now = { day: d("2026-12-14"), min: 600 };
const show = (x: string) => { const p = parsePhrase(x, now); return `${p.title} | ${p.rule?.type} ${p.rule?.date ?? ""}${p.rule?.times ? ` ${p.rule.times}` : ""}${p.rule?.carry ? " !" : ""}`; };
afterEach(() => useLang("ru"));

it("срабатывает раз в год, начиная с первого раза; 29 февраля — 28-го в обычный год", () => {
  const r: Rule = { type: "yearly", date: "2027-03-14", allDay: true };
  expect(["2026-03-14", "2027-03-14", "2027-04-14", "2028-03-14"].map((x) => matchesDay(r, d(x)))).toEqual([false, true, false, true]);
  const leap: Rule = { ...r, date: "2028-02-29" };
  expect(["2029-02-28", "2032-02-28", "2032-02-29"].map((x) => matchesDay(leap, d(x)))).toEqual([true, false, true]);
  expect(fmtDay(firstDay(r, now.day)!)).toBe("2027-03-14");
  expect(nextFire(r, TZ, localToUtc(d("2027-03-15"), 0, TZ))).toBe(localToUtc(d("2028-03-14"), 540, TZ));
});

describe("фразы", () => {
  it("по-русски", () => {
    expect(show("каждый год 14 марта оплатить домен")).toBe("Оплатить домен | yearly 2027-03-14");
    expect(show("14 марта каждого года в 10 поздравить маму")).toBe("Поздравить маму | yearly 2027-03-14 10:00");
    expect(show("ежегодно 20.12 страховка, до отметки")).toBe("Страховка | yearly 2026-12-20 !");
    expect(show("каждое 14 марта день рождения Оли")).toBe("День рождения Оли | yearly 2027-03-14");
    expect(show("раз в год проверить котёл")).toBe("Проверить котёл | yearly 2026-12-14");
    expect(show("каждый месяц 5 числа аренда")).toBe("Аренда | monthly ");
    expect(show("завтра подготовить ежегодный отчёт")).toBe("Подготовить ежегодный отчёт | once 2026-12-15");
    expect(whenText(parsePhrase("каждый год 14 марта оплатить домен", now).rule!, now.day)).toBe("Каждый год 14 марта, в течение дня");
  });
  it("по-английски и на эсперанто", () => {
    useLang("en");
    expect(show("pay for the domain every year on March 14")).toBe("Pay for the domain | yearly 2027-03-14");
    expect(show("every March 14 call mom at 10")).toBe("Call mom | yearly 2027-03-14 10:00");
    expect(show("check the boiler yearly")).toBe("Check the boiler | yearly 2026-12-14");
    expect(show("finish the yearly report tomorrow")).toBe("Finish the yearly report | once 2026-12-15");
    useLang("eo");
    expect(show("ĉiujare la 14-an de marto pagi la domajnon")).toBe("Pagi la domajnon | yearly 2027-03-14");
  });
});

it("«до отметки»: неотмеченный прошлый год ждёт рядом с новым", () => {
  const t: WithId<Task> = { id: "a", k: "task", title: "Страховка", rule: { type: "yearly", date: "2026-12-20", allDay: true, carry: true }, est: null, created: localToUtc(now.day, 600, TZ) };
  const open = (day: string) => buildDay([t], new Map(), d(day), d(day), TZ).allDay.map((l) => l.slot);
  expect(open("2026-12-19")).toEqual([]);
  expect(open("2027-05-01")).toEqual(["2026-12-20"]);
  expect(open("2027-12-21")).toEqual(["2026-12-20", "2027-12-20"]);
});
