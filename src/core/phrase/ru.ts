/** Русские правила разбора. Что найдено — вырезается из фразы, остаток станет названием. */
import { weekStart, dayParts, type Rule } from "../schedule";
import { addMonths, dated as datedFrom, nextDate, nextWd, NOTHING, NOT_SUM, NOT_SUM_AFTER, DASHED, soon, STOP, B, E, type Cut, type Found, type Now } from "./cut";

const WD = ["понедельник(?:ам?|у)?|пн", "вторник(?:ам?|у)?|вт", "сред(?:а|у|ам|ы|е)|ср", "четверг(?:ам?|у)?|чт", "пятниц(?:а|у|ам|ы|е)|пт", "суббот(?:а|у|ам|ы|е)|сб", "воскресень(?:е|я|ям|ю)|вс"];
const ANY_WD = WD.join("|");
const wdOf = (s: string) => WD.findIndex((w) => new RegExp(`^(?:${w})$`, "iu").test(s)) + 1;
const MONTHS = ["янв(?:аря|арь)?", "фев(?:раля|раль)?", "март?а?", "апр(?:еля|ель)?", "ма[йя]", "июн[ья]?", "июл[ья]?", "авг(?:уста?)?", "сен(?:тября|тябрь|т)?", "окт(?:ября|ябрь)?", "ноя(?:бря|брь)?", "дек(?:абря|абрь)?"];
const ONES: Record<string, number> = { один: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9 };
const TEENS: Record<string, number> = { десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19 };
const TENS: Record<string, number> = { двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90 };
const MANY: Record<string, number> = { ...TEENS, ...Object.fromEntries(Object.entries(TENS).flatMap(([t, n]) => [...Object.entries(ONES).map(([o, k]) => [`${t} ${o}`, n + k]), [t, n]])) };
const WORDS: Record<string, number> = { ...ONES, ...MANY };
const NUM = `\\d{1,3}|${Object.keys(MANY).join("|")}|${Object.keys(ONES).join("|")}`;
const num = (s: string) => WORDS[s.toLowerCase()] ?? Number(s);

export const LEFT = "в|во|на|к|с|и|по|начиная с";

export function readRu(c: Cut, now: Now): Found {
  const take = c.take;
  const dated = (d: number, mo: number, year?: string) => datedFrom(now, d, mo, year);
  take("(?:напомни(?:те|ть)?|напоминай(?:те)?)(?: мне)?(?: о том)?(?:,? что)?");
  const rule: Partial<Rule> = {};
  const backlog = take("(?:добавь |добавить |запиши |закинь )?в бэклог(?: добавь)?|когда-нибудь|как-нибудь потом|(?:отложи |отложить )?на потом|потом(?=:)");

  let date: number | null = null;
  let week: number | null = null;
  let times: number[] = [];
  let fallback: number | null = null; // «каждое утро» без точного времени
  let part: "утр" | "дн" | "веч" | null = null;
  let m: RegExpExecArray | null;

  if (backlog) return { ...NOTHING, backlog: true };

  // ---------- Повторы ----------
  if (take("до отметки|пока не (?:отмечу|сделаю)")) rule.carry = true;
  if ((m = take(`(?:в )?последн(?:ий|его) день (?:кажд\\p{L}+ )?месяца`))) Object.assign(rule, { type: "monthly", days: [-1] });
  else if ((m = take(`(\\d{1,2})(?:-?го)?(?: числа)? кажд(?:ого|ый) месяца?|кажд(?:ый|ого) месяца?,? (\\d{1,2})(?:-?го)?(?: числа)?|кажд(?:ое|ого) (\\d{1,2})(?:-?[ое]?е|-?го)? числ[оа]|ежемесячно,? (\\d{1,2})(?:-?го)?(?: числа)?`))) {
    const d = Number(m[1] ?? m[2] ?? m[3] ?? m[4]);
    if (d >= 1 && d <= 31) Object.assign(rule, { type: "monthly", days: [d] });
  } else if (take("каждый месяц|ежемесячно")) Object.assign(rule, { type: "monthly", days: [] });
  else if (take(`кажд(?:ый|ого) года?|ежегодно|раз в год|кажд(?:ое|ого)(?= \\d{1,2}(?:-?го)? (?:${MONTHS.join("|")})${E})`)) rule.type = "yearly";
  else if (take("(?:по|в) будн(?:ям|ие дни|им дням|и)|кажд\\p{L}+ будн\\p{L}+(?: д(?:ень|ня))?")) Object.assign(rule, { type: "weekly", days: [1, 2, 3, 4, 5] });
  else if (take("по выходным|кажд\\p{L}+ выходн\\p{L}+")) Object.assign(rule, { type: "weekly", days: [6, 7] });
  else if ((m = take(`(?:кажд\\p{L}+|по) (?:${ANY_WD})(?:(?:, ?| и (?:по |кажд\\p{L}+ )?| )(?:${ANY_WD}))*`))) {
    const days = (m[0].match(new RegExp(`${B}(?:${ANY_WD})${E}`, "giu")) ?? []).map(wdOf).filter(Boolean);
    Object.assign(rule, { type: "weekly", days });
  } else if (take("через день")) Object.assign(rule, { type: "daily", every: 2 });
  else if ((m = take(`кажд\\p{L}+ (${NUM}) (?:дн\\p{L}+|день|недел\\p{L}+)|раз в (${NUM}) (?:дн\\p{L}+|день|недел\\p{L}+)`))) {
    Object.assign(rule, { type: "daily", every: num(m[1] ?? m[2]) * (/недел/i.test(m[0]) ? 7 : 1) });
  } else if (take("кажд(?:ую|ая) неделю|еженедельно|раз в неделю")) Object.assign(rule, { type: "weekly", days: [] });
  else if (take("кажд(?:ое|ый) утро|по утрам")) (Object.assign(rule, { type: "daily", every: 1 }), (part = "утр"), (fallback = 9 * 60));
  else if (take("кажд(?:ый|ое) вечер|по вечерам")) (Object.assign(rule, { type: "daily", every: 1 }), (part = "веч"), (fallback = 19 * 60));
  else if (take("ежедневно|каждый день")) Object.assign(rule, { type: "daily", every: 1 });

  // ---------- Через … ----------
  if ((m = take("через (?:(?<ch>\\d{1,2}):(?<cm>[0-5]\\d)(?::\\d{2})?(?: час(?:а|ов|ик\\p{L}*)?)?|(?<half>полчас(?:а|ов|ик\\p{L}*)?)|(?<quart>четверть часа)|(?<hourHalf>полтора часа|часа полтора|час с половиной)"
    + `|(?<nHalf>${NUM}) с половиной час(?:а|ов|ик\\p{L}*)?|(?<dec>\\d{1,2}[.,]\\d{1,2}) ?(?:час(?:а|ов|ик\\p{L}*)?|ч)|час(?:а|ов) (?<hBack>${NUM})|минут (?<mBack>${NUM})`
    + `|(?:(?<h>${NUM}) ?)?(?<hour>час(?:а|ов|ик\\p{L}*)?|ч)(?:\\.? ?(?:и )?(?<hm>${NUM}) ?(?:минут\\p{L}*|мин|м)| (?<word>${Object.keys(MANY).join("|")})| (?<digits>\\d{2})${STOP})?`
    + `|(?:(?<m>${NUM}) ?)?(?:минут\\p{L}*|мин))`))) [date, times] = soon(now, m.groups!, num);
  else if ((m = take(`через (?:(${NUM}) )?(дн\\p{L}+|день|недел\\p{L}+|месяц\\p{L}*)`))) {
    const n = m[1] ? num(m[1]) : 1;
    date = /^м/i.test(m[2]) ? addMonths(now.day, n) : now.day + n * (/^н/i.test(m[2]) ? 7 : 1);
  }

  // ---------- Неделя ----------
  if (!rule.type && date === null) {
    if (take("на (?:следующей|той|будущей) неделе")) week = weekStart(now.day) + 7;
    else if (take("на (?:этой |текущей )?неделе")) week = weekStart(now.day);
  }

  // ---------- Даты ----------
  const from = "(?:(начиная с|с) |на |к |ко |во? )?";
  let begins = false;
  let todayWd = false;
  if (date === null) {
    if ((m = take(`${from}послезавтра`))) date = now.day + 2;
    else if ((m = take(`${from}завтра`))) date = now.day + 1;
    else if ((m = take(`${from}(?:сегодня|сегодняшнего дня)`))) date = now.day;
    else if ((m = take(`${from}(\\d{1,2})(?:-?го)? (${MONTHS.join("|")})(?: (\\d{4})(?: г(?:ода|\\.)?)?)?`))) {
      const mo = MONTHS.findIndex((x) => new RegExp(`^(?:${x})$`, "iu").test(m![3])) + 1;
      date = dated(Number(m[2]), mo, m[4]);
    } else if ((m = c.look(`${from}${NOT_SUM}${DASHED}`)) && dated(Number(m[2]), Number(m[3]), m[4]) !== null) {
      take(m[0]);
      date = dated(Number(m[2]), Number(m[3]), m[4]);
    } else if ((m = c.look(`${from}${NOT_SUM}(\\d{1,2})\\.(\\d{2})(?:\\.(\\d{4}|\\d{2}))?${NOT_SUM_AFTER}`)) && (m[4] || !/^во? /i.test(m[0]) || Number(m[2]) > 23)) {
      // «в 9.30» — это время, «20.12» — дата
      const d = dated(Number(m[2]), Number(m[3]), m[4]);
      if (d !== null) (take(m[0].replace(/\./g, "\\.")), (date = d));
    } else if ((m = take(`${from}(\\d{1,2})(?:-?го(?: числа)?| числа)`))) date = nextDate(now.day, Number(m[2]));
    else if ((m = take(`(?:(начиная с) |на |к |во? )(следующ\\p{L}+ |эт\\p{L}+ |ближайш\\p{L}+ )?(${ANY_WD})`))) {
      const wd = wdOf(m[3]);
      todayWd = dayParts(now.day).wd === wd && !/^след/i.test(m[2] ?? "");
      date = /^след/i.test(m[2] ?? "") ? weekStart(now.day) + 7 + wd - 1 : nextWd(now.day, wd);
    } else if (take("(?:на|в) (?:эти )?выходны[ех]")) date = dayParts(now.day).wd >= 6 ? now.day : nextWd(now.day, 6);
    begins = /^начиная/i.test(m?.[1] ?? "");
  }

  // ---------- Время ----------
  if ((m = take("утром|с утра"))) (part = "утр"), (fallback = 9 * 60);
  // «С днём рождения», «с Днём учителя» — праздник, а не время
  else if ((m = take("(?<!(?:^|[^\\p{L}])[сС] )(?:днём|днем)"))) (part = "дн"), (fallback = 14 * 60);
  else if ((m = take("вечером"))) (part = "веч"), (fallback = 19 * 60);
  if (!times.length) {
    const one = "\\d{1,2}(?:[:.]\\d{2})?(?: ?(?:час(?:ов|а)?|ч))?(?: (?:утра|дня|вечера|ночи))?";
    m = take(`(?:в|к|около) ${one}(?:(?:, ?(?:и )?| и )(?:в )?${one})*|\\d{1,2}:\\d{2}(?:(?:, ?| и )(?:в )?\\d{1,2}:\\d{2})*`);
    if (m) {
      const list = [...m[0].matchAll(/(\d{1,2})(?:[:.](\d{2}))?(?: ?(?:час(?:ов|а)?|ч))?(?: (утра|дня|вечера|ночи))?/giu)].map((x) => {
        let h = Number(x[1]);
        const mi = Number(x[2] ?? 0);
        const p = (x[3] ?? "").toLowerCase();
        if ((p === "вечера" || (!p && part === "веч")) && h < 12) h += 12;
        else if ((p === "дня" || (!p && part === "дн")) && h < 8) h += 12;
        else if (p === "ночи" && h === 12) h = 0;
        return h < 24 && mi < 60 ? h * 60 + mi : NaN;
      });
      if (list.some(Number.isNaN)) c.back(m[0]); // не время — вернуть в название
      else times = list;
    } else if (take("в полдень")) times = [12 * 60];
  }
  if (!times.length && fallback !== null) times = [fallback];
  return { rule, date, week, times, fallback, begins, todayWd };
}
