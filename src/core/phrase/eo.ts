/** Правила разбора для эсперанто. Буквы с крышечками понимаются и без них: morgaŭ, morgaux, morgau. */
import { dayParts, weekStart, type Rule } from "../schedule";
import { addMonths, B, dated, DASHED, E, nextDate, nextWd, NOTHING, soon, STOP, type Cut, type Found, type Now } from "./cut";

const HATS: Record<string, string> = { ĉ: "(?:ĉ|c[xh]?)", ĝ: "(?:ĝ|g[xh]?)", ĥ: "(?:ĥ|h[xh]?)", ĵ: "(?:ĵ|j[xh]?)", ŝ: "(?:ŝ|s[xh]?)", ŭ: "(?:ŭ|ux?|w)" };
export const hats = (src: string) => src.replace(/[ĉĝĥĵŝŭ]/g, (x) => HATS[x]);

const WD = ["lund", "mard", "merkred", "ĵaŭd", "vendred", "sabat", "dimanĉ"].map((w) => `${w}(?:ojn?|on?|e)`);
const ANY = WD.join("|");
const wdOf = (s: string) => WD.findIndex((w) => new RegExp(`^(?:${hats(w)})$`, "i").test(s)) + 1;
const MONTHS = ["januar", "februar", "mart", "april", "maj", "juni", "juli", "aŭgust", "septembr", "oktobr", "novembr", "decembr"].map((x) => `${x}on?`);
const MONTH = MONTHS.join("|");
const moOf = (s: string) => MONTHS.findIndex((x) => new RegExp(`^(?:${hats(x)})$`, "i").test(s)) + 1;
const ONES = ["unu", "du", "tri", "kvar", "kvin", "ses", "sep", "ok", "naŭ", "dek"];
/** Место слова в списке и есть число минус один: до 99 */
const WORDS = Array.from({ length: 99 }, (_, i) => {
  const [tens, one] = [Math.floor((i + 1) / 10), (i + 1) % 10];
  return [tens > 1 ? `${ONES[tens - 1]}dek` : tens ? "dek" : "", one ? ONES[one - 1] : ""].filter(Boolean).join(" ");
});
const alt = (words: string[]) => [...words].sort((a, b) => b.length - a.length).join("|");
const NUM = `\\d{1,3}|${alt(WORDS)}`;
const num = (s: string) => WORDS.findIndex((w) => new RegExp(`^(?:${hats(w)})$`, "i").test(s)) + 1 || Number(s);
/** Часы словами: «je la oka» */
const HOURS = [...ONES, "dek[- ]?unu", "dek[- ]?du"].map((w) => `${w}an?`);
const hourOf = (s: string) => HOURS.findIndex((w) => new RegExp(`^(?:${hats(w)})$`, "i").test(s)) + 1;
/** «25-a», «25-an», «25a» */
const A = "(?:-?an?)";

export const LEFT = hats("je|en|al|por|de|la|kaj|ĝis|ekde|dum|ĉirkaŭ|antaŭ");

export function readEo(c: Cut, now: Now): Found {
  const take = c.take;
  const rule: Partial<Rule> = {};
  let date: number | null = null;
  let week: number | null = null;
  let times: number[] = [];
  let fallback: number | null = null;
  let part: "mat" | "tag" | "vesp" | null = null;
  let begins = false;
  let todayWd = false;
  let m: RegExpExecArray | null;

  take("(?:bonvolu )?(?:re)?memorig(?:u|i)(?: min| al mi)?(?: (?:pri|ke))?");
  if (take("(?:aldonu |metu |aldoni )?(?:al|en) (?:la )?(?:listo )?iam|iam(?: poste)?|iun tagon")) return { ...NOTHING, backlog: true };

  // ---------- Повторы ----------
  if (take("ĝis (?:ĝi estos )?farit[ae]|ĝis mi (?:faros|markos)(?: ĝin)?")) rule.carry = true;
  if (take("(?:en |je )?la lastan? tagon? de (?:la|ĉiu) monato|ĉiumonate,? (?:en |je )?la lastan? tagon?")) Object.assign(rule, { type: "monthly", days: [-1] });
  else if ((m = take(`(?:je )?(?:la )?(\\d{1,2})${A}(?: tagon?)?(?: de)? ĉiun? monaton?|(?:ĉiumonate|ĉiun monaton),? (?:je )?la (\\d{1,2})${A}(?: tagon?)?|ĉiun (\\d{1,2})${A}(?: tagon)? de (?:la )?monato`))) {
    const d = Number(m[1] ?? m[2] ?? m[3]);
    if (d >= 1 && d <= 31) Object.assign(rule, { type: "monthly", days: [d] });
  } else if (take("ĉiumonate|ĉiun monaton")) Object.assign(rule, { type: "monthly", days: [] });
  else if (take("ĉiujare|ĉiun jaron|unufoje (?:jare|en jaro)")) rule.type = "yearly";
  else if (take("(?:ĉiu)?labortage|(?:en |dum )?(?:la |ĉiuj )?labortagojn?|ĉiun labortagon")) Object.assign(rule, { type: "weekly", days: [1, 2, 3, 4, 5] });
  else if (take("ĉiusemajnfine|ĉiun semajnfinon|(?:en |dum )?(?:la |ĉiujn? )?semajnfinojn?")) Object.assign(rule, { type: "weekly", days: [6, 7] });
  else if ((m = take(`ĉiu(?:n |jn )?(?:${ANY})(?:(?:, ?(?:kaj )?| kaj | )(?:ĉiu(?:n )?)?(?:${ANY}))*`))) {
    const days = [...m[0].matchAll(new RegExp(hats(`(?:${B}|ĉiu)(${ANY})${E}`), "giu"))].map((x) => wdOf(x[1]));
    Object.assign(rule, { type: "weekly", days: days.filter(Boolean) });
  } else if (take("ĉiun (?:duan|alian|2-?an) tagon")) Object.assign(rule, { type: "daily", every: 2 });
  else if (take("ĉiun (?:duan|alian|2-?an) semajnon")) Object.assign(rule, { type: "daily", every: 14 });
  else if ((m = take(`ĉiujn (${NUM}) (tagojn|semajnojn)|ĉiun (\\d{1,3})-?an (tagon|semajnon)`))) {
    Object.assign(rule, { type: "daily", every: num(m[1] ?? m[3]) * (/^s/i.test(m[2] ?? m[4]) ? 7 : 1) });
  } else if (take("ĉiusemajne|ĉiun semajnon")) Object.assign(rule, { type: "weekly", days: [] });
  else if (take("ĉiumatene|ĉiun matenon")) (Object.assign(rule, { type: "daily", every: 1 }), (part = "mat"), (fallback = 9 * 60));
  else if (take("ĉiuvespere|ĉiun vesperon")) (Object.assign(rule, { type: "daily", every: 1 }), (part = "vesp"), (fallback = 19 * 60));
  else if (take("ĉiutage|ĉiun tagon")) Object.assign(rule, { type: "daily", every: 1 });

  // ---------- Post … ----------
  if ((m = take("post (?:(?<ch>\\d{1,2}):(?<cm>[0-5]\\d)(?::\\d{2})?(?: horoj?)?|(?<half>duon(?:a )?horon?)|(?<quart>kvaron(?:a )?horon?)|(?<hourHalf>(?:unu )?horo kaj duono)"
    + `|(?<nHalf>${NUM}) (?:horoj kaj duono|kaj duona horoj)|(?<dec>\\d{1,2}[.,]\\d{1,2}) ?(?:horoj?|h)`
    + `|(?:(?<h>${NUM}) ?)?(?<hour>horoj?|h)(?:,? ?(?:kaj )?(?<hm>${NUM}) ?(?:minutoj?|min|m)| (?<digits>\\d{2})${STOP})?`
    + `|(?:(?<m>${NUM}) ?)?(?:minutoj?|min))`))) [date, times] = soon(now, m.groups!, num);
  else if ((m = take(`post (?:(${NUM}) )?(tagoj?|semajnoj?|monatoj?)`))) {
    const n = m[1] ? num(m[1]) : 1;
    date = /^m/i.test(m[2]) ? addMonths(now.day, n) : now.day + n * (/^s/i.test(m[2]) ? 7 : 1);
  }

  // ---------- Неделя и даты ----------
  const from = "(?:(ekde|komencante de|komence de) |je |en |por |ĝis |antaŭ )?";
  const next = "(?:venont|sekv|sekvont|proksim)";
  if (!rule.type && date === null) {
    const nextWeek = `(?:(?:dum |en |por )?(?:la )?${next}an? semajnon?|venontsemajne|sekvasemajne|sekvsemajne)`;
    if ((m = take(`(?:en )?(?:la )?(${ANY}) (?:de )?${nextWeek}|${nextWeek},? (?:en )?(?:la )?(${ANY})`))) date = weekStart(now.day) + 6 + wdOf(m[1] ?? m[2]);
    else if (take(nextWeek)) week = weekStart(now.day) + 7;
    else if (take("ĉi-?semajne|(?:dum |en |por )?(?:ĉi tiun?|tiun? ĉi|la nunan?) semajnon?|dum la semajno")) week = weekStart(now.day);
  }
  if (date === null) {
    if ((m = take(`${from}post ?morgaŭ`))) date = now.day + 2;
    else if ((m = take(`${from}morgaŭ`))) date = now.day + 1;
    else if ((m = take("ĉi-?vespere|ĉi tiun vesperon"))) (date = now.day), (part = "vesp"), (fallback = 19 * 60);
    else if ((m = take(`${from}hodiaŭ`))) date = now.day;
    else if ((m = take(`${from}(?:la )?(\\d{1,2})${A}?(?: de)? (${MONTH})(?: (\\d{4}))?`))) date = dated(now, Number(m[2]), moOf(m[3]), m[4]);
    else if ((m = take(`${from}(\\d{4})-(\\d{2})-(\\d{2})`))) date = dated(now, Number(m[4]), Number(m[3]), m[2]);
    else if ((m = c.look(`${from}${DASHED}`)) && dated(now, Number(m[2]), Number(m[3]), m[4]) !== null) {
      take(m[0]);
      date = dated(now, Number(m[2]), Number(m[3]), m[4]);
    } else if ((m = c.look(`${from}(\\d{1,2})\\.(\\d{2})(?:\\.(\\d{4}|\\d{2}))?`)) && (m[4] || !/^je /i.test(m[0]) || Number(m[2]) > 23)) {
      const d = dated(now, Number(m[2]), Number(m[3]), m[4]);
      if (d !== null) (take(m[0].replace(/\./g, "\\.")), (date = d));
    } else if ((m = take(`(ekde|komencante de|komence de) la (\\d{1,2})${A}(?: tagon?)?|^()la (\\d{1,2})-?an(?! hor)|(?:(?:ĝis|antaŭ|por) )?()la (\\d{1,2})${A}(?=\\s*(?:[,.;:\u0001]|je |$))`))) {
      // «legi la 2-an ĉapitron» — не дата: число берём в начале, в конце или после «ekde»
      date = nextDate(now.day, Number(m[2] ?? m[4] ?? m[6]));
    } else if ((m = take(`${from}(?:la )?(${next}an? |ĉi tiun? )?(${ANY})`))) {
      const wd = wdOf(m[3]);
      const later = new RegExp(`^${next}`, "i").test(m[2] ?? "");
      todayWd = dayParts(now.day).wd === wd && !later;
      date = later ? weekStart(now.day) + 6 + wd : nextWd(now.day, wd);
    } else if (take("(?:ĉi-?)?semajnfine|(?:en |dum |por )?(?:la |ĉi tiun? )semajnfinon?")) date = dayParts(now.day).wd >= 6 ? now.day : nextWd(now.day, 6);
    begins = new RegExp(`^(?:ekde|komenc)`, "i").test(m?.[1] ?? "");
  }

  // ---------- Время ----------
  if (take("(?:fru)?matene|en la mateno")) (part = "mat"), (fallback = 9 * 60);
  else if (take("posttagmeze|en la posttagmezo")) (part = "tag"), (fallback = 14 * 60);
  else if (take("vespere|en la vespero|nokte")) (part = "vesp"), (fallback = 19 * 60);
  if (!times.length) {
    const one = `(?:\\d{1,2}(?:[:.]\\d{2})?${A}?|${alt(HOURS)})(?: horon?)?(?: kaj (?:duono|kvarono))?`;
    const digits = "\\d{1,2}:\\d{2}";
    if ((m = take(`(?:je|ĉirkaŭ|antaŭ|ĝis) (?:la )?${one}(?:(?:, ?(?:kaj )?| kaj )(?:je )?(?:la )?${one})*|la (?:\\d{1,2}${A}|${alt(HOURS)}) horon?|${digits}(?:(?:, ?| kaj )(?:je )?${digits})*`))) {
      const list = [...m[0].matchAll(new RegExp(hats(`${B}(?:(\\d{1,2})(?:[:.](\\d{2}))?|(${alt(HOURS)})${E})(?:${A})?(?: horon?)?(?: kaj (duono|kvarono))?`), "giu"))].map((x) => {
        let h = x[1] ? Number(x[1]) : hourOf(x[3]);
        const mi = x[4] ? (/^d/i.test(x[4]) ? 30 : 15) : Number(x[2] ?? 0);
        if ((part === "vesp" && h < 12) || (part === "tag" && h < 8)) h += 12;
        return h < 24 && mi < 60 ? h * 60 + mi : NaN;
      });
      if (!list.length || list.some(Number.isNaN)) c.back(m[0]);
      else times = list;
    } else if (take("(?:je )?tagmez[eo]")) times = [12 * 60];
    else if (take("(?:je )?noktomez[eo]")) times = [0];
  }
  return { rule, date, week, times, fallback, begins, todayWd };
}
