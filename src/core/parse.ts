/**
 * Разбор фразы на самом устройстве: «каждый понедельник в 9 вынести мусор» → дело и расписание.
 * Правила языка (phrase/) находят в тексте куски про время и вырезают их, остаток — название.
 * Не нашли ничего — rule: null, и страница сама спрашивает «когда?».
 */
import { lang } from "./lang";
import { Cut, type Found, type Now } from "./phrase/cut";
import { LEFT as LEFT_EN, readEn } from "./phrase/en";
import { hats, LEFT as LEFT_EO, readEo } from "./phrase/eo";
import { LEFT as LEFT_RU, readRu } from "./phrase/ru";
import { dayParts, fmtDay, fmtMinutes, matchesDay, normalizeRule, parseDate, slotMinutes, type Rule } from "./schedule";

export type { Now };
// Минус перед числом — не маркер: «-5.85$» — сумма
const BULLET = /^\s*(?:(?:[-–—](?!\d)|[•*·▪◦●☐☑✓✔⬜✅])\s*|\d{1,3}[.)]\s+|\[[ xXхХ]?\]\s*)/u;
export interface Parsed { title: string; rule: Rule | null; /** Срока нет, но сказано «до отметки»: дело встанет на открытый день с переносом */ carry?: boolean }

function read(text: string, now: Now): [Found, string] {
  // Кириллицу разбираем по-русски при любом языке надписей
  const l = /[а-яё]/i.test(text) ? "ru" : lang;
  const c = new Cut(text, l === "eo" ? hats : undefined);
  const found = l === "ru" ? readRu(c, now) : l === "en" ? readEn(c, now) : readEo(c, now);
  return [found, c.rest(l === "ru" ? LEFT_RU : l === "en" ? LEFT_EN : LEFT_EO)];
}

export function parsePhrase(input: string, now: Now): Parsed {
  const [f, title] = read(input.replace(/\s+/g, " ").trim(), now);
  if (f.backlog) return { title, rule: { type: "once", backlog: true } };
  const { rule, week, begins } = f;
  let date = f.date;
  const times = f.times.length || f.fallback === null ? f.times : [f.fallback];
  const slots: Partial<Rule> = times.length ? { times: times.map(fmtMinutes) } : { allDay: true };

  if (rule.type) {
    if (rule.type === "weekly" && !rule.days!.length) (rule.days = [dayParts(date ?? now.day).wd]), (date = begins ? date : null);
    if (rule.type === "monthly" && !rule.days!.length) (rule.days = [dayParts(date ?? now.day).d]), (date = begins ? date : null);
    if (rule.type === "yearly") rule.date = fmtDay(date ?? now.day);
    else if (rule.type === "daily" && rule.every! > 1) rule.start = fmtDay(date ?? now.day);
    else if (date !== null) rule.start = fmtDay(date);
    return { title, rule: normalizeRule({ ...rule, ...slots }) };
  }
  if (week !== null && !times.length) return { title, rule: { type: "once", date: fmtDay(week), week: true } };
  if (date === null && !times.length) return { title, rule: null, ...(rule.carry && { carry: true }) };
  if (f.todayWd && times.length && times[0] > now.min) date = now.day;
  if (date === null) date = week ?? (now.open !== undefined && now.open > now.day ? now.open : Math.max(...times) > now.min ? now.day : now.day + 1);
  return { title, rule: normalizeRule({ type: "once", date: fmtDay(date), ...slots, carry: begins || rule.carry }) };
}

/** Слова, которые в заголовке списка ничего не значат: «завтра сделать:» */
const FILLER = /^(?:сделать|дела|надо|нужно|план|to ?do|do|tasks?|plan|fari|taskoj)?$/i;

/**
 * Текст → дела: каждая строка отдельно, а «завтра в 9: оплатить счёт, записаться к врачу» — ещё и по запятым.
 * Срок из заголовка с двоеточием относится ко всем делам под ним. Одно дело — список из одного.
 */
export function parseTasks(input: string, now: Now): Parsed[] {
  const lines = input.split(/\n/).map((l) => l.replace(BULLET, "").trim()).filter(Boolean);
  const out: Parsed[] = [];
  let head = "";
  for (const line of lines) {
    const m = /^([^:]+(?::\d{2}[^:]*)*):(?:\s+(.*))?$/u.exec(line);
    const top = m && parsePhrase(m[1], now);
    if (m && (top?.rule || top?.carry) && FILLER.test(top.title) && (m[2] || lines.length > 1)) {
      // Бэклог по запятым не делим: там пишут мысли целиком
      const items = !m[2] ? [] : top.rule?.backlog ? [m[2]] : m[2].split(/(?<!\d)[,;]|[,;](?!\d)/).map((x) => x.trim()).filter(Boolean);
      for (const x of items) out.push(under(m[1], x, now));
      head = m[2] ? "" : m[1];
    } else out.push(head ? under(head, line, now) : parsePhrase(line, now));
  }
  return out.filter((p) => p.title || lines.length === 1);
}

/** Дело под заголовком: «завтра» + «в 12 обед». Если у дела свой срок, не похожий на уточнение, — берём его. */
function under(head: string, text: string, now: Now): Parsed {
  const own = parsePhrase(text, now);
  const both = parsePhrase(`${head} ${text}`, now);
  if (own.rule && own.title !== both.title) return own;
  return { title: own.title, rule: both.rule, ...((own.carry || both.carry) && { carry: true }) };
}

/** Ближайший день, когда дело появится в списке, — чтобы сказать, куда оно попало */
export function firstDay(rule: Rule, today: number, min = 0): number | null {
  if (rule.backlog) return null;
  if (rule.type === "once") return parseDate(rule.date);
  for (let d = today; d < today + 800; d++) {
    if (matchesDay(rule, d) && (d > today || rule.allDay || slotMinutes(rule).some((t) => t > min))) return d;
  }
  return null;
}
