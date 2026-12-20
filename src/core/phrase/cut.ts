/** Общее для всех языков: вырезание кусков из фразы и даты. */
import { dayNum, dayParts, parseDate, type Rule } from "../schedule";

/** open — день, открытый на экране: на него встаёт время без даты, если он впереди */
export interface Now { day: number; min: number; open?: number }
/** Что язык нашёл во фразе; собирает из этого расписание parse.ts */
export interface Found {
  backlog?: boolean;
  rule: Partial<Rule>;
  date: number | null;
  /** Понедельник недели, если сказано «на неделе» */
  week: number | null;
  times: number[];
  /** Время для «утром», «вечером» без точного часа */
  fallback: number | null;
  /** «Начиная с…»: дело ждёт до отметки */
  begins: boolean;
  /** Назван сегодняшний день недели: если время ещё не прошло, это сегодня */
  todayWd: boolean;
}
export const NOTHING: Found = { rule: {}, date: null, week: null, times: [], fallback: null, begins: false, todayWd: false };

/** Границы слова: кириллицу и буквы с крышечками обычный \b не знает */
export const B = "(?<![\\p{L}\\d])";
export const E = "(?![\\p{L}\\d])";

/** «-21.06 eur», «€9.99»: это сумма, а не дата. Перед числом — знак или валюта, после — валюта */
const CUR = "eur|euro?s?|евро|usd|долл\\p{L}*|руб(?:л\\p{L}*)?|р\\.|gbp|chf|uah|грн|byn|kzt|тенге|rub|[€$£₽¥]";
export const NOT_SUM = `(?<![-+−–€$£₽¥]\\s?)`;
export const NOT_SUM_AFTER = `(?!\\s?(?:${CUR})(?![\\p{L}\\d]))`;

/** 25-12-2027. Год — только целиком, и не внутри номера подлиннее: «8-25-12-2027» — не дата */
export const DASHED = "(?<![\\p{L}\\d]-)(\\d{1,2})-(\\d{1,2})-(\\d{4})(?!-[\\p{L}\\d])";

export class Cut {
  constructor(public s: string, private prepare = (src: string) => src) {}
  look = (src: string): RegExpExecArray | null => new RegExp(`${B}(?:${this.prepare(src)})${E}`, "iu").exec(this.s);
  /** Найти кусок и вырезать его; на его месте остаётся метка, чтобы потом убрать повисший предлог */
  take = (src: string): RegExpExecArray | null => {
    const m = this.look(src);
    if (m) this.s = `${this.s.slice(0, m.index)}\u0001${this.s.slice(m.index + m[0].length)}`;
    return m;
  };
  /** Вырезали зря — вернуть */
  back = (text: string) => void (this.s = this.s.replace("\u0001", () => text));
  /** Убрать метки, повисшие предлоги и знаки по краям */
  rest(left: string): string {
    const t = this.s
      .replace(new RegExp(`(?<![\\p{L}\\d])(?:(?:${left})\\s+)*(?:${left})\\s*(?=\u0001)`, "giu"), "")
      // Минус перед числом остаётся: «завтра -21.06 eur»
      .replace(/[\s,;:—–-]*\u0001(?:[\s,;:]|[—–-](?!\d))*/g, " ")
      .replace(/\s+/g, " ")
      .replace(/ \.$/, "")
      .replace(/^(?:[\s,.;:]|[—–-](?!\d))+|[\s,;:—–-]+$/g, "");
    return t ? t[0].toUpperCase() + t.slice(1) : "";
  }
}

/** Конец фразы или знак: после него число без слова «минут» — точно минуты, а не «20 отжиманий» */
export const STOP = "(?=\\s*(?:[,.;:\u0001]|$))";
/**
 * «Через 1 час 20 минут» в любом языке → день и минуты суток. Имена кусков общие для всех правил:
 * ch:cm — «1:20», half, quart, hourHalf — «полчаса», «четверть часа», «полтора часа», nHalf — «два с половиной часа»,
 * dec — «1,5 часа», hour — слово «час» с числом h и минутами hm,
 * hBack и mBack — «часа два», «минут 20», остальное — минуты m.
 */
export function soon(now: Now, g: Record<string, string | undefined>, num: (s: string) => number): [number, number[]] {
  const n = (s: string | undefined) => (s ? num(s) : 1);
  const plus = g.cm ? Number(g.ch) * 60 + Number(g.cm)
    : g.half ? 30 : g.quart ? 15 : g.hourHalf ? 90
    : g.nHalf ? num(g.nHalf) * 60 + 30
    : g.dec ? Math.round(Number(g.dec.replace(",", ".")) * 60)
    : g.hBack ? num(g.hBack) * 60
    : g.hour ? n(g.h) * 60 + (g.hm ?? g.word ?? g.digits ? num((g.hm ?? g.word ?? g.digits)!) : 0)
    : n(g.m ?? g.mBack);
  const at = now.min + plus;
  return [now.day + Math.floor(at / 1440), [at % 1440]];
}

/** Следующий день недели; сегодняшний не подходит — с ним разбирается вызывающий */
export const nextWd = (day: number, wd: number) => day + ((wd - dayParts(day).wd + 7) % 7 || 7);
export function addMonths(day: number, n: number): number {
  const p = dayParts(day);
  const last = new Date(Date.UTC(p.y, p.m - 1 + n + 1, 0)).getUTCDate();
  return dayNum(p.y, p.m + n, Math.min(p.d, last));
}
/** Ближайшее такое число месяца, начиная с сегодня */
export function nextDate(from: number, d: number): number | null {
  for (let i = from; i < from + 62; i++) if (dayParts(i).d === d) return i;
  return null;
}
/** Число и месяц; без года — ближайшие */
export function dated(now: Now, d: number, mo: number, year?: string): number | null {
  const y = year ? Number(year.length === 2 ? `20${year}` : year) : dayParts(now.day).y;
  const at = (yy: number) => parseDate(`${yy}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  const n = at(y);
  return n !== null && !year && n < now.day ? at(y + 1) : n;
}
