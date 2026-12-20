import { afterEach, describe, expect, it } from "vitest";
import { whenText } from "../src/core/actions";
import { detect, useLang } from "../src/core/lang";
import { en } from "../src/core/lang/en";
import { eo } from "../src/core/lang/eo";
import { ru } from "../src/core/lang/ru";
import { parsePhrase } from "../src/core/parse";
import { parseDate } from "../src/core/schedule";
import { describeRule } from "../src/core/words";

// Суббота, 12 декабря 2026, 15:00
const now = { day: parseDate("2026-12-12")!, min: 15 * 60 };
const show = (s: string) => {
  const r = parsePhrase(s, now);
  return `${r.title} | ${r.rule ? describeRule(r.rule) : "?"}`;
};
afterEach(() => useLang("ru"));

describe("язык", () => {
  it("берётся первый знакомый из браузера, иначе английский", () => {
    expect(detect(["ru-RU", "en"])).toBe("ru");
    expect(detect(["uk", "ru"])).toBe("ru");
    expect(detect(["fr-FR", "eo"])).toBe("eo");
    expect(detect(["de"])).toBe("en");
    expect(detect([])).toBe("en");
  });
  it("русская фраза понятна при любом языке", () => {
    useLang("en");
    expect(show("завтра в 9 позвонить в банк")).toBe("Позвонить в банк | 13 December 2026 at 09:00");
  });
  it("куда попало дело", () => {
    useLang("en");
    expect(whenText(parsePhrase("call mom tomorrow at 9", now).rule!, now.day)).toBe("tomorrow at 09:00");
    useLang("eo");
    expect(whenText(parsePhrase("ĉi-semajne ordigi la balkonon", now).rule!, now.day)).toBe("ĉi-semajne");
  });
  it("никакая надпись не осталась русской, пустой или с пустым местом вместо значения", () => {
    const walk = (x: unknown, path: string, l: string): void => {
      if (typeof x === "function") return void [1, 2, 5, 60, 120].forEach((n) => walk(path.endsWith("weekly") || path.endsWith("monthly") ? x([1, 2]) : path.endsWith("list") || path.endsWith("times") ? x(["a", "b"]) : x(n, (n % 12) + 1, path.endsWith("range") ? (n % 12) + 1 : n), path, l));
      if (typeof x === "object") return Object.entries(x!).forEach(([k, v]) => walk(v, `${path}.${k}`, l));
      expect(String(x), `${l}${path}`).not.toMatch(/undefined|NaN|\[object/);
      if (l !== "ru" && !path.startsWith(".settings.language")) expect(String(x), `${l}${path}`).not.toMatch(/[а-яё]/i);
      if (!/every\.|monthDay\.|\.day$/.test(path)) expect(String(x), `${l}${path}`).not.toBe("");
    };
    walk(ru, "", "ru"); walk(en, "", "en"); walk(eo, "", "eo");
  });
});

describe("английский", () => {
  it.each([
    ["tomorrow at 9 call the bank", "Call the bank | 13 December 2026 at 09:00"],
    ["Call the bank tomorrow at 9", "Call the bank | 13 December 2026 at 09:00"],
    ["call mom 25-12-2027", "Call mom | 25 December 2027, any time"],
    ["call mom on 12-25-2027 at 9", "Call mom | 25 December 2027 at 09:00"],
    ["call mom 5-6-2027", "Call mom 5-6-2027 | ?"],
    ["remind me to water the plants tomorrow at 7pm", "Water the plants | 13 December 2026 at 19:00"],
    ["remind me tomorrow at 7 pm to water the plants", "Water the plants | 13 December 2026 at 19:00"],
    ["tomorrow morning jog", "Jog | 13 December 2026 at 09:00"],
    ["tomorrow at 7 in the evening cinema", "Cinema | 13 December 2026 at 19:00"],
    ["tonight at 8 dinner with Ann", "Dinner with Ann | 12 December 2026 at 20:00"],
    ["buy cat food today", "Buy cat food | 12 December 2026, any time"],
    ["take the documents the day after tomorrow", "Take the documents | 14 December 2026, any time"],
    ["dinner at 18:30", "Dinner | 12 December 2026 at 18:30"],
    ["6:30 pm dinner", "Dinner | 12 December 2026 at 18:30"],
    ["workout at 9", "Workout | 13 December 2026 at 09:00"],
    ["lunch at noon on Monday", "Lunch | 14 December 2026 at 12:00"],
    ["wake up at half past six tomorrow", "Wake up | 13 December 2026 at 06:30"],
    ["hand in the report on Monday", "Hand in the report | 14 December 2026, any time"],
    ["call mom Monday at 5pm", "Call mom | 14 December 2026 at 17:00"],
    ["sauna on saturday at 20:00", "Sauna | 12 December 2026 at 20:00"],
    ["doctor next Wednesday at 10:15", "Doctor | 16 December 2026 at 10:15"],
    ["next week on Wednesday see the doctor", "See the doctor | 16 December 2026, any time"],
    ["dentist January 15 at 11", "Dentist | 15 January 2027 at 11:00"],
    ["dentist on 15th of January at 11am", "Dentist | 15 January 2027 at 11:00"],
    ["pick up the parcel Dec 20", "Pick up the parcel | 20 December 2026, any time"],
    ["pick up the parcel by 12/20", "Pick up the parcel | 20 December 2026, any time"],
    ["pay the bill on the 25th", "Pay the bill | 25 December 2026, any time"],
    ["pay the rent starting the 25th", "Pay the rent | 25 December 2026, any time, until done"],
    ...["1 hour 20 minutes", "an hour and twenty minutes", "1h 20m", "1h20m", "1 hr 20 min", "an hour twenty", "1 hour 20", "1:20", "1:20:00", "eighty minutes"]
      .map((x): [string, string] => [`take out the laundry in ${x}`, "Take out the laundry | 12 December 2026 at 16:20"]),
    ["call mom in an hour and a half", "Call mom | 12 December 2026 at 16:30"],
    ["call mom in two and a half hours", "Call mom | 12 December 2026 at 17:30"],
    ["call mom in 1.5 hours", "Call mom | 12 December 2026 at 16:30"],
    ["call mom in a quarter of an hour", "Call mom | 12 December 2026 at 15:15"],
    ["in twenty-five minutes call mom", "Call mom | 12 December 2026 at 15:25"],
    ["in an hour call mom", "Call mom | 12 December 2026 at 16:00"],
    ["in 20 minutes turn off the oven", "Turn off the oven | 12 December 2026 at 15:20"],
    ["call dad in half an hour", "Call dad | 12 December 2026 at 15:30"],
    ["check the server in 10 hours", "Check the server | 13 December 2026 at 01:00"],
    ["water the cactus in three days", "Water the cactus | 15 December 2026, any time"],
    ["book a doctor in a week", "Book a doctor | 19 December 2026, any time"],
    ["clean the balcony this week", "Clean the balcony | Week of 7–13 December"],
    ["clean the balcony next week", "Clean the balcony | Week of 14–20 December"],
    ["add to backlog: learn to cook ramen", "Learn to cook ramen | Later, no date"],
    ["save for later: learn to cook ramen", "Learn to cook ramen | Later, no date"],
    ["visit Iceland someday", "Visit Iceland | Later, no date"],
    ["every day at 9 and 21 vitamins", "Vitamins | Every day at 09:00 and 21:00"],
    ["vitamins every day at 9am and 9pm", "Vitamins | Every day at 09:00 and 21:00"],
    ["pills daily at 9 and 10 pm", "Pills | Every day at 21:00 and 22:00"],
    ["exercise every morning", "Exercise | Every day at 09:00"],
    ["every evening at 10 brush teeth", "Brush teeth | Every day at 22:00"],
    ["every weekday at 8:30 vitamins", "Vitamins | On weekdays at 08:30"],
    ["take out the trash every Monday", "Take out the trash | Every Mon, any time"],
    ["English on Tuesdays and Thursdays at 7pm", "English | Every Tue and Thu at 19:00"],
    ["every mon, wed and fri at 10 swimming", "Swimming | Every Mon, Wed and Fri at 10:00"],
    ["water the plants every 3 days", "Water the plants | Every 3 days, any time"],
    ["run every other day", "Run | Every other day, any time"],
    ["pay rent on the 25th of every month", "Pay rent | Every month on the 25th, any time"],
    ["every month on the 5th read the meters", "Read the meters | Every month on the 5th, any time"],
    ["close the report on the last day of the month at 17:00", "Close the report | Every month on the last day at 17:00"],
  ])("%s", (text, want) => { useLang("en"); expect(show(text)).toBe(want); });

  it.each(["Buy 2 stamps", "Call the bank", "Read chapter 5", "Buy milk 3.2", "Buy sun cream", "Prepare the weekly report", "Read the 2nd chapter", "Discuss 5/6", "Find a flight at 25", "May be useful", "Sat nav update", "Open 24/7 support", "Buy a monthly pass", "Read about 3 cities"])(
    "не время: %s", (text) => { useLang("en"); expect(show(text)).toBe(`${text} | ?`); });
});

describe("эсперанто", () => {
  it.each([
    ["morgaŭ je la 9 telefoni al la banko", "Telefoni al la banko | 13-a de decembro 2026 je 09:00"],
    ["morgaux je la 9 telefoni al la banko", "Telefoni al la banko | 13-a de decembro 2026 je 09:00"],
    ["Telefoni al la banko morgau je la naŭa", "Telefoni al la banko | 13-a de decembro 2026 je 09:00"],
    ["memorigu min morgaŭ je la 7 vespere akvumi la florojn", "Akvumi la florojn | 13-a de decembro 2026 je 19:00"],
    ["kuri morgaŭ matene", "Kuri | 13-a de decembro 2026 je 09:00"],
    ["hodiaŭ aĉeti manĝaĵon por la kato", "Aĉeti manĝaĵon por la kato | 12-a de decembro 2026, iam ajn dum la tago"],
    ["postmorgaŭ porti la dokumentojn", "Porti la dokumentojn | 14-a de decembro 2026, iam ajn dum la tago"],
    ["vespermanĝi je 18:30", "Vespermanĝi | 12-a de decembro 2026 je 18:30"],
    ["gimnastiko je la 9-a horo", "Gimnastiko | 13-a de decembro 2026 je 09:00"],
    ["gimnastiko je la oka kaj duono", "Gimnastiko | 13-a de decembro 2026 je 08:30"],
    ["tagmanĝi lunde je tagmezo", "Tagmanĝi | 14-a de decembro 2026 je 12:00"],
    ["lunde sendi la raporton", "Sendi la raporton | 14-a de decembro 2026, iam ajn dum la tago"],
    ["saŭno sabate je la 20", "Saŭno | 12-a de decembro 2026 je 20:00"],
    ["venontan merkredon je 10:15 kuracisto", "Kuracisto | 16-a de decembro 2026 je 10:15"],
    ["dentisto la 15-an de januaro je la 11", "Dentisto | 15-a de januaro 2027 je 11:00"],
    ["20.12 preni la pakaĵon", "Preni la pakaĵon | 20-a de decembro 2026, iam ajn dum la tago"],
    ["pagi la fakturon la 25-an", "Pagi la fakturon | 25-a de decembro 2026, iam ajn dum la tago"],
    ["la 25-an je la 10 pagi la luon", "Pagi la luon | 25-a de decembro 2026 je 10:00"],
    ["ekde la 25-a pagi la luon", "Pagi la luon | 25-a de decembro 2026, iam ajn dum la tago, ĝis farita"],
    ...["unu horo kaj dudek minutoj", "horo 20 minutoj", "1 h 20 min", "1h20m", "1 horo 20", "1:20", "1:20:00", "okdek minutoj"]
      .map((x): [string, string] => [`elpreni la tolaĵon post ${x}`, "Elpreni la tolaĵon | 12-a de decembro 2026 je 16:20"]),
    ["telefoni post du horoj kaj duono", "Telefoni | 12-a de decembro 2026 je 17:30"],
    ["telefoni post horo kaj duono", "Telefoni | 12-a de decembro 2026 je 16:30"],
    ["telefoni post 1,5 horoj", "Telefoni | 12-a de decembro 2026 je 16:30"],
    ["telefoni post kvaronhoro", "Telefoni | 12-a de decembro 2026 je 15:15"],
    ["telefoni post kvardek kvin minutoj", "Telefoni | 12-a de decembro 2026 je 15:45"],
    ["post 20 minutoj malŝalti la fornon", "Malŝalti la fornon | 12-a de decembro 2026 je 15:20"],
    ["post duonhoro telefoni al patro", "Telefoni al patro | 12-a de decembro 2026 je 15:30"],
    ["post tri tagoj akvumi la kakton", "Akvumi la kakton | 15-a de decembro 2026, iam ajn dum la tago"],
    ["post semajno viziti la kuraciston", "Viziti la kuraciston | 19-a de decembro 2026, iam ajn dum la tago"],
    ["ĉi-semajne ordigi la balkonon", "Ordigi la balkonon | Dum la semajno 7–13 de decembro"],
    ["ordigi la balkonon venontan semajnon", "Ordigi la balkonon | Dum la semajno 14–20 de decembro"],
    ["iam lerni kuiri", "Lerni kuiri | Iam, sen dato"],
    ["ĉiutage je la 9 kaj la 21 vitaminoj", "Vitaminoj | Ĉiutage je 09:00 kaj 21:00"],
    ["ĉiumatene gimnastiko", "Gimnastiko | Ĉiutage je 09:00"],
    ["ĉiuvespere je la 10 purigi la dentojn", "Purigi la dentojn | Ĉiutage je 22:00"],
    ["labortage je 8:30 vitaminoj", "Vitaminoj | Labortage je 08:30"],
    ["ĉiun lundon elporti la rubon", "Elporti la rubon | Ĉiun lundon, iam ajn dum la tago"],
    ["ciulunde kaj ciujaude je la 19 angla", "Angla | Ĉiun lundon kaj ĵaŭdon je 19:00"],
    ["ĉiun mardon, merkredon kaj vendredon je la 10 naĝi", "Naĝi | Ĉiun mardon, merkredon kaj vendredon je 10:00"],
    ["akvumi la florojn ĉiujn 3 tagojn", "Akvumi la florojn | Ĉiujn 3 tagojn, iam ajn dum la tago"],
    ["kuri ĉiun duan tagon", "Kuri | Ĉiun duan tagon, iam ajn dum la tago"],
    ["la 25-an de ĉiu monato pagi la luon", "Pagi la luon | Ĉiumonate la 25-an, iam ajn dum la tago"],
    ["ĉiumonate la 5-an legi la mezurilojn", "Legi la mezurilojn | Ĉiumonate la 5-an, iam ajn dum la tago"],
    ["la lastan tagon de la monato je la 17 fermi la raporton", "Fermi la raporton | Ĉiumonate la lastan tagon je 17:00"],
  ])("%s", (text, want) => { useLang("eo"); expect(show(text)).toBe(want); });

  it.each(["Aĉeti 2 poŝtmarkojn", "Telefoni al la banko", "Legi ĉapitron 5", "Aĉeti lakton 3.2", "Legi la 2-an ĉapitron", "Trovi flugon je 25"])(
    "не время: %s", (text) => { useLang("eo"); expect(show(text)).toBe(`${text} | ?`); });
});

describe("просроченное не путается с «жду»", () => {
  it("подпись просроченного без слова «ждёт»", () => {
    expect([ru.card.since("13 декабря", 2), en.card.since("13 December", 2), eo.card.since("13-a de decembro", 2)])
      .toEqual(["не сделано с 13 декабря · 2 дня", "not done since 13 December · 2 days", "ne farita ekde la 13-a de decembro · 2 tagoj"]);
  });
});
