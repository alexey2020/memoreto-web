/** Английские правила разбора. */
import { dayParts, weekStart, type Rule } from "../schedule";
import { addMonths, B, dated, E, nextDate, nextWd, NOTHING, NOT_SUM, NOT_SUM_AFTER, DASHED, soon, STOP, type Cut, type Found, type Now } from "./cut";

const WD = ["monday|mon", "tuesday|tues|tue", "wednesday|wed", "thursday|thurs|thur|thu", "friday|fri", "saturday|sat", "sunday|sun"];
/** Без предлога берём только полные названия: «sun cream» и «sat down» — не дни */
const FULL = WD.map((w) => w.split("|")[0]).join("|");
const ANY = WD.join("|");
const wdOf = (s: string) => WD.findIndex((w) => new RegExp(`^(?:${w})s?$`, "i").test(s)) + 1;
const MONTHS = ["jan(?:uary)?", "feb(?:ruary)?", "mar(?:ch)?", "apr(?:il)?", "may", "june?", "july?", "aug(?:ust)?", "sept?(?:ember)?", "oct(?:ober)?", "nov(?:ember)?", "dec(?:ember)?"];
const MONTH = MONTHS.join("|");
const moOf = (s: string) => MONTHS.findIndex((x) => new RegExp(`^(?:${x})$`, "i").test(s)) + 1;
const ONES: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9 };
const TEENS: Record<string, number> = { ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const MANY: Record<string, number> = { ...TEENS, ...Object.fromEntries(Object.entries(TENS).flatMap(([t, n]) => [...Object.entries(ONES).map(([o, k]) => [`${t} ${o}`, n + k]), [t, n]])) };
const WORDS: Record<string, number> = { a: 1, an: 1, ...ONES, ...MANY };
const MANY_RE = Object.keys(MANY).join("|").replaceAll(" ", "[ -]");
const NUM = `\\d{1,3}|${MANY_RE}|${Object.keys(ONES).join("|")}|an|a`;
const num = (s: string) => WORDS[s.toLowerCase().replace("-", " ")] ?? Number(s);
const TH = "(?:st|nd|rd|th)";
const END = "(?=\\s*(?:[,.;:\u0001]|$))";

export const LEFT = "at|on|in|by|to|of|from|for|until|the|and|starting";

export function readEn(c: Cut, now: Now): Found {
  const take = c.take;
  const rule: Partial<Rule> = {};
  let date: number | null = null;
  let week: number | null = null;
  let times: number[] = [];
  let fallback: number | null = null;
  let part: "am" | "noon" | "pm" | null = null;
  let begins = false;
  let todayWd = false;
  let m: RegExpExecArray | null;

  const asked = take("(?:please )?(?:remind me|don['’]t let me forget)(?: (?:to|that|about))?");
  if (take("(?:add |put )?(?:to|in|into|on) (?:the |my )?backlog|backlog(?=:)|(?:save |put )?for later|later(?=:)|some ?day")) return { ...NOTHING, backlog: true };

  // ---------- Повторы ----------
  if (take("until (?:it(?: is|['’]s) )?done|until i (?:do|check|mark) it(?: off)?")) rule.carry = true;
  if (take("(?:on )?(?:the )?last day of (?:the|every|each) month")) Object.assign(rule, { type: "monthly", days: [-1] });
  else if ((m = take(`(?:on )?(?:the )?(\\d{1,2})${TH}?(?: day)?(?: of)? (?:every|each) month|(?:every|each) month,? on (?:the |day )?(\\d{1,2})${TH}?|monthly,? on (?:the |day )?(\\d{1,2})${TH}?|every (\\d{1,2})${TH} of the month`))) {
    const d = Number(m[1] ?? m[2] ?? m[3] ?? m[4]);
    if (d >= 1 && d <= 31) Object.assign(rule, { type: "monthly", days: [d] });
  } else if (take(`(?:every|each|once a) month|monthly${END}`)) Object.assign(rule, { type: "monthly", days: [] });
  else if (take(`(?:every|each|once a) year|annually|yearly(?= on)|yearly${END}|(?:every|each)(?= (?:(?:${MONTH}) \\d|(?:the )?\\d{1,2}${TH}?(?: of)? (?:${MONTH})${E}))`)) rule.type = "yearly";
  else if (take("(?:every|each) (?:weekday|workday|working day)|(?:on )?(?:weekdays|workdays|working days)")) Object.assign(rule, { type: "weekly", days: [1, 2, 3, 4, 5] });
  else if (take("(?:every|each) weekend|(?:on )?weekends")) Object.assign(rule, { type: "weekly", days: [6, 7] });
  else if ((m = take(`(?:every|each) (?:${ANY})s?(?:(?:, ?(?:and )?| and | & | )(?:every |each )?(?:${ANY})s?)*|(?:on )?(?:${FULL})s(?:(?:, ?(?:and )?| and | & )(?:${FULL})s)*`))) {
    Object.assign(rule, { type: "weekly", days: (m[0].match(new RegExp(`${B}(?:${ANY})s?${E}`, "giu")) ?? []).map(wdOf).filter(Boolean) });
  } else if (take("every (?:other|second|2nd) day")) Object.assign(rule, { type: "daily", every: 2 });
  else if (take("every (?:other|second|2nd) week")) Object.assign(rule, { type: "daily", every: 14 });
  else if ((m = take(`(?:once )?every (${NUM}) (days|weeks)`))) Object.assign(rule, { type: "daily", every: num(m[1]) * (/^w/i.test(m[2]) ? 7 : 1) });
  else if (take(`(?:every|each|once a) week|weekly${END}`)) Object.assign(rule, { type: "weekly", days: [] });
  else if (take("(?:every|each) morning")) (Object.assign(rule, { type: "daily", every: 1 }), (part = "am"), (fallback = 9 * 60));
  else if (take("(?:every|each) (?:evening|night)")) (Object.assign(rule, { type: "daily", every: 1 }), (part = "pm"), (fallback = 19 * 60));
  else if (take(`every ?day|each day|daily${END}|daily(?= at)`)) Object.assign(rule, { type: "daily", every: 1 });

  // ---------- In … ----------
  if ((m = take("in (?:(?<ch>\\d{1,2}):(?<cm>[0-5]\\d)(?::\\d{2})?(?: hours?)?|(?<half>half an hour|(?:a )?half hour)|(?<quart>(?:a )?quarter (?:of an )?hour)|(?<hourHalf>an hour and a half)"
    + `|(?<nHalf>${NUM}) and a half hours?|(?<dec>\\d{1,2}\\.\\d{1,2}) ?(?:hours?|hrs?|h)`
    + `|(?<h>${NUM}) ?(?<hour>hours?|hrs?|h)(?:,? ?(?:and )?(?<hm>${NUM}) ?(?:minutes?|mins?|m)| (?<word>${MANY_RE})| (?<digits>\\d{2})${STOP})?`
    + `|(?<m>${NUM}) ?(?:minutes?|mins?))`))) [date, times] = soon(now, m.groups!, num);
  else if ((m = take(`in (${NUM}) (days?|weeks?|months?)`))) {
    const n = num(m[1]);
    date = /^m/i.test(m[2]) ? addMonths(now.day, n) : now.day + n * (/^w/i.test(m[2]) ? 7 : 1);
  }

  // ---------- Неделя и даты ----------
  const from = "(?:(starting(?: on| from)?|beginning(?: on| from)?|from|since) |on |by |for )?";
  if (!rule.type && date === null) {
    if ((m = take(`(?:on |by )?(${ANY}) (?:of )?next week|next week,? (?:on )?(${ANY})`))) date = weekStart(now.day) + 6 + wdOf(m[1] ?? m[2]);
    else if (take("(?:for |during )?next week")) week = weekStart(now.day) + 7;
    else if (take("(?:for |during )?this week")) week = weekStart(now.day);
  }
  if (date === null) {
    if ((m = take(`${from}(?:the )?day after tomorrow`))) date = now.day + 2;
    else if ((m = take(`${from}(?:tomorrow|tmrw)`))) date = now.day + 1;
    else if ((m = take("tonight|this evening"))) (date = now.day), (part = "pm"), (fallback = 19 * 60);
    else if ((m = take("this afternoon"))) (date = now.day), (part = "noon"), (fallback = 14 * 60);
    else if ((m = take("this morning"))) (date = now.day), (part = "am"), (fallback = 9 * 60);
    else if ((m = take(`${from}today`))) date = now.day;
    else if ((m = take(`${from}(?:the )?(\\d{1,2})${TH}?(?: of)? (${MONTH})(?:,? (\\d{4}))?`))) date = dated(now, Number(m[2]), moOf(m[3]), m[4]);
    else if ((m = take(`${from}(${MONTH}) (?:the )?(\\d{1,2})${TH}?(?:,? (\\d{4}))?`))) date = dated(now, Number(m[3]), moOf(m[2]), m[4]);
    else if ((m = take(`${from}(\\d{4})-(\\d{2})-(\\d{2})`))) date = dated(now, Number(m[4]), Number(m[3]), m[2]);
    else if ((m = c.look(`${from}${NOT_SUM}(\\d{1,2})\\.(\\d{2})(?:\\.(\\d{4}|\\d{2}))?${NOT_SUM_AFTER}`)) && (m[4] || Number(m[3]) > 0) && Number(m[3]) <= 12) {
      const d = dated(now, Number(m[2]), Number(m[3]), m[4]);
      if (d !== null && !c.look(`at ${m[2]}\\.${m[3]}`)) (take(m[0].replace(/\./g, "\\.")), (date = d));
    } else if ((m = c.look(`(?:(starting|from) |on |by |for )(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d{2}))?`) ?? c.look(`${from}${NOT_SUM}${DASHED}`))) {
      // 20/12 и 12/20 понятны всем, а 5/6 в разных странах — разные дни: не угадываем
      const [a, b] = [Number(m[2]), Number(m[3])];
      const d = a > 12 ? dated(now, a, b, m[4]) : b > 12 ? dated(now, b, a, m[4]) : null;
      if (d !== null) (take(m[0]), (date = d));
    } else if ((m = take(`(?:(starting(?: on| from)?|beginning(?: on)?|from|since) |on |by |for )the (\\d{1,2})${TH}|()the (\\d{1,2})${TH}${END}`))) date = nextDate(now.day, Number(m[2] ?? m[4]));
    else if ((m = take(`(?:(starting(?: on| from)?|beginning(?: on)?|from|since) |on |by |for )?(next |this |coming )?(${FULL})|(?:(starting(?: on| from)?|from) |on |by |next )(${ANY})`))) {
      const wd = wdOf(m[3] ?? m[5]);
      const next = /next /i.test(m[0]);
      todayWd = dayParts(now.day).wd === wd && !next;
      date = next ? weekStart(now.day) + 6 + wd : nextWd(now.day, wd);
      begins = !!m[4];
    } else if ((m = take("(?:on |at |for |over )?(?:the |(this )|(next ))weekend"))) date = (dayParts(now.day).wd >= 6 ? now.day : nextWd(now.day, 6)) + (m[2] ? 7 : 0);
    begins ||= /^(?:start|begin|from|since)/i.test(m?.[1] ?? "");
  }

  // ---------- Время ----------
  if (take("(?:in the |\u0001 )morning")) (part = "am"), (fallback = 9 * 60);
  else if (take("(?:in the |\u0001 )afternoon")) (part = "noon"), (fallback = 14 * 60);
  else if (take("(?:in the |\u0001 )evening|at night|\u0001 night")) (part = "pm"), (fallback = 19 * 60);
  if (!times.length) {
    const half = "[ap]\\.?m\\.?";
    const one = `\\d{1,2}(?:[:.]\\d{2})?(?: ?${half}| o['’]?clock)?`;
    const and = "(?:, ?(?:and )?| and | & )";
    if ((m = take(`(?:at )?(half past|quarter past|quarter to) (${NUM})(?: ?(${half}))?`))) {
      const h = clockHour(num(m[2]), m[3], part);
      const at = h * 60 + (/half/i.test(m[1]) ? 30 : /past/i.test(m[1]) ? 15 : -15);
      if (at >= 0 && at < 1440) times = [at];
      else c.back(m[0]);
    } else if ((m = take(`at ${one}(?:${and}(?:at )?${one})*|(?:(?:by|around|about) )?(?:\\d{1,2}(?::\\d{2})? ?${half}|\\d{1,2}:\\d{2})(?:${and}(?:at )?(?:\\d{1,2}(?::\\d{2})? ?${half}|\\d{1,2}:\\d{2}))*`))) {
      const raw = [...m[0].matchAll(new RegExp(`(\\d{1,2})(?:[:.](\\d{2}))?(?: ?(${half}))?`, "giu"))];
      const list: number[] = [];
      // «at 9 and 10 pm» — оба вечером: отметка достаётся и предыдущим, если порядок не сломается
      for (let i = raw.length - 1; i >= 0; i--) {
        const [, h, mi = "0", own] = raw[i];
        const after = raw[i + 1]?.[3];
        const inherited = !own && after && !raw[i][2] && clockHour(Number(h), after, null) * 60 < list[0] ? after : undefined;
        if (inherited) raw[i][3] = inherited;
        const hour = clockHour(Number(h), own ?? inherited, part);
        list.unshift(hour < 24 && Number(mi) < 60 ? hour * 60 + Number(mi) : NaN);
      }
      if (list.some(Number.isNaN)) c.back(m[0]);
      else times = list;
    } else if (take("(?:at )?(?:noon|midday)")) times = [12 * 60];
    else if (take("at midnight")) times = [0];
  }
  // «remind me tomorrow to call» — «to» осталось от напоминания
  if (asked) take("^[\\s\u0001]*to(?= )");
  return { rule, date, week, times, fallback, begins, todayWd };
}

function clockHour(h: number, half: string | undefined, part: "am" | "noon" | "pm" | null): number {
  if (half) return h < 1 || h > 12 ? NaN : (h % 12) + (/^p/i.test(half) ? 12 : 0);
  if ((part === "pm" && h < 12) || (part === "noon" && h < 8)) return h + 12;
  return h;
}
