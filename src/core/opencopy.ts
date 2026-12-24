/**
 * Открытая копия — обычная веб-страница: человек читает её в любом браузере без Memoreto,
 * а внутри лежат те же данные в JSON, из которых Memoreto восстановит всё точно.
 * Код синхронизации и секреты кольца сюда не попадают (store.ts).
 */
import { endOf, isEvent, ONCE } from "./day";
import { fmtEstimate } from "./estimate";
import { lang, t } from "./lang";
import { fmtMinutes, localDay, localMinutes, parseDate } from "./schedule";
import type { Snapshot } from "./store";
import type { Data, Task, WithId } from "./types";
import { dateText, describeRule } from "./words";

export interface OpenRecord { id: string; at: number; data: Data }
/** names — как называются виды записей: версия, которая вида не знает, скажет, что именно она не показывает */
export interface OpenCopy { app: "memoreto"; open: 1; made: string; names?: Record<string, string>; records: OpenRecord[] }

/** Виды записей, которые понимает эта версия, и их имена для человека; служебным имя не нужно */
const KINDS: Record<Exclude<Data["k"], "gone" | "ring">, () => string> = {
  task: () => t.tabs.day, shop: () => t.shop.title, goal: () => t.tabs.goals, note: () => t.tabs.notes, cat: () => t.settings.cats, block: () => t.settings.blocks, mark: () => "", snooze: () => "", set: () => "",
};
export const kindNames = () => Object.fromEntries(Object.entries(KINDS).map(([k, name]) => [k, name()] as const).filter(([, name]) => name));

const ID = "memoreto-data";
const esc = (x: string) => x.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** «<» внутри данных закрыл бы тег раньше времени */
const embed = (x: OpenCopy) => JSON.stringify(x, null, 1).replace(/</g, "\\u003c");

/** Данные из страницы или из отдельного JSON; null — это не открытая копия */
export function readOpenCopy(text: string): OpenCopy | null {
  const m = new RegExp(`<script type="application/json" id="${ID}">([\\s\\S]*?)</script>`).exec(text);
  try {
    const x = JSON.parse(m ? m[1] : text) as OpenCopy;
    return x?.app === "memoreto" && x.open >= 1 && Array.isArray(x.records) ? x : null;
  } catch {
    return null;
  }
}

/** Запись целая и понятна этой версии */
function validRecord(r: OpenRecord): boolean {
  const d = r?.data as Data | undefined;
  if (!/^[0-9a-f]{32}$/.test(r?.id) || !Number.isFinite(r.at) || !d) return false;
  if (d.k === "task") {
    if (!TYPES.includes(d.rule?.type)) return false;
    try { describeRule(d.rule); } catch { return false; }
    if ((d.rule.type === "once" || d.rule.type === "yearly") && !d.rule.backlog && parseDate(d.rule.date) === null) return false;
    return typeof d.title === "string" && Number.isFinite(d.created);
  }
  if (d.k === "mark" || d.k === "snooze") return typeof d.task === "string" && typeof d.slot === "string";
  if (d.k === "cat") return typeof d.name === "string" && typeof d.color === "string";
  if (d.k === "block") return typeof d.name === "string" && Number.isFinite(d.created);
  if (d.k === "goal") return typeof d.title === "string" && Number.isInteger(d.year) && Number.isFinite(d.created);
  if (d.k === "note") return typeof d.text === "string" && Number.isFinite(d.created);
  return d.k === "shop" ? typeof d.title === "string" : d.k === "set";
}

const TYPES = ["once", "daily", "weekly", "monthly", "yearly"];

export interface Checked {
  /** Что восстановится, вместе с записями незнакомых видов: они лежат тихо и появятся в версии, которая их знает */
  records: OpenRecord[];
  /** Незнакомые виды: имя (пустое, если его нет в копии) и сколько таких записей */
  later: { name: string; count: number }[];
  /** Названия записей, которые восстановить нельзя */
  broken: string[];
}
/** Разобрать копию на то, что восстановится, и остальное */
export function checkCopy(copy: OpenCopy): Checked {
  const out: Checked = { records: [], later: [], broken: [] };
  const lost = new Set<unknown>();
  const kinds = new Map<string, number>();
  for (const r of copy.records) {
    const d = r?.data as { k?: unknown; title?: unknown; name?: unknown } | undefined;
    if (typeof d?.k === "string" && d.k !== "gone" && d.k !== "ring" && !Object.hasOwn(KINDS, d.k) && /^[0-9a-f]{32}$/.test(r.id) && Number.isFinite(r.at)) {
      kinds.set(d.k, (kinds.get(d.k) ?? 0) + 1);
      out.records.push(r);
    } else if (validRecord(r)) out.records.push(r);
    else {
      lost.add(r?.id);
      out.broken.push([d?.title, d?.name].find((x): x is string => typeof x === "string" && !!x.trim()) ?? "?");
    }
  }
  // Отметки дела, которое не восстановится, никому не нужны
  out.records = out.records.filter(({ data: d }) => !((d.k === "mark" || d.k === "snooze") && lost.has(d.task)));
  const name = (k: string) => { const x = copy.names && Object.hasOwn(copy.names, k) ? copy.names[k] : ""; return typeof x === "string" ? x.slice(0, 40) : ""; };
  out.later = [...kinds].map(([k, count]) => ({ name: name(k), count }));
  return out;
}

export function openCopyPage(s: Snapshot, copy: OpenCopy, tz: string): string {
  const cat = new Map(s.cats.map((c) => [c.id, c.name]));
  const block = new Map(s.blocks.map((b) => [b.id, b.name]));
  const goal = new Map(s.goals.map((g) => [g.id, g.title]));
  const item = (x: WithId<Task>, when = "", extra = "") => {
    const small = [when, cat.get(x.cat ?? "") ?? "", block.get(x.block ?? "") ?? "", x.est ? fmtEstimate(x.est) : "", x.nag ? t.add.nag : "", goal.get(x.goal ?? "") ?? "", extra].filter(Boolean).join(" · ");
    return `<li>${x.star ? "★ " : ""}${esc(x.title)}${small && ` <small>${esc(small)}</small>`}${x.note ? `<p>${esc(x.note)}</p>` : ""}</li>`;
  };
  const list = (items: string[]) => `<ul>\n${items.join("\n")}\n</ul>`;
  const section = (title: string, body: string) => (body ? `<h2>${esc(title)}</h2>\n${body}` : "");

  const doneAt = (x: WithId<Task>) => s.marks.get(x.id)?.get(ONCE)?.at;
  const tasks = s.tasks.filter((x) => !isEvent(x));
  // Прежние настройки дела у события не действуют — их и не показываем
  const events = s.tasks.filter(isEvent).map((x) => item({ ...x, est: null, nag: undefined, goal: undefined }, describeRule({ ...x.rule, carry: undefined }) + (endOf(x) ? `–${endOf(x)}` : "")));
  const once = tasks.filter((x) => x.rule.type === "once" && doneAt(x) === undefined);
  const byDay = new Map<string, { day: number; items: [number, string][] }>();
  for (const x of once.filter((x) => !x.rule.backlog)) {
    const day = parseDate(x.rule.date)!;
    const name = x.rule.week ? describeRule(x.rule) : dateText(day, true);
    const group = byDay.get(name) ?? { day, items: [] };
    // Время — началом строки; остальное о сроке — словами
    const when = x.rule.week || x.rule.allDay ? "" : x.rule.times?.length ? x.rule.times.join(", ") : describeRule(x.rule);
    const [h, m] = (x.rule.times?.[0] ?? "").split(":").map(Number);
    group.items.push([x.rule.times?.length ? h * 60 + m : -1, item(x, when)]);
    byDay.set(name, group);
  }
  const days = [...byDay].sort((a, b) => a[1].day - b[1].day)
    .map(([name, g]) => `<h3>${esc(name)}</h3>\n${list(g.items.sort((a, b) => a[0] - b[0]).map((x) => x[1]))}`).join("\n");
  const some = (xs: string[]) => (xs.length ? list(xs) : "");
  const done = tasks.filter((x) => doneAt(x) !== undefined).sort((a, b) => doneAt(b)! - doneAt(a)!);
  const c = t.copy;
  const made = Date.parse(copy.made);
  const title = c.title(t.date.at(dateText(localDay(made, tz), true), fmtMinutes(localMinutes(made, tz))));

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${esc(title)}</title>
<style>
:root { color-scheme: light dark }
body { font: 16px/1.45 system-ui, sans-serif; max-width: 640px; margin: 0 auto; padding: 24px 16px 64px }
h1 { font-size: 24px } h2 { font-size: 20px; margin: 36px 0 8px } h3 { font-size: 16px; margin: 20px 0 4px }
ul { padding-left: 20px; margin: 0 } li { margin: 6px 0; overflow-wrap: anywhere } small, .hint { opacity: .7 }
li p { margin: 2px 0 0; white-space: pre-wrap }
</style>
</head>
<body>
<h1>${esc(title)}</h1>
<p class="hint">${esc(c.about)}</p>
${[
  ...[...new Set(s.goals.map((g) => g.year))].sort().map((y) => section(t.goals.title(y), list(s.goals.filter((g) => g.year === y).map((g) =>
    `<li>${esc(g.title)}${g.done ? ` <small>${esc(t.goals.reached)}</small>` : ""}${g.proof ? `<p>${esc(g.proof)}</p>` : ""}${g.note ? `<p>${esc(g.note)}</p>` : ""}</li>`)))),
  section(t.day.events, some(events)),
  section(c.tasks, days),
  section(c.repeat, some(tasks.filter((x) => x.rule.type !== "once").map((x) => item(x, describeRule(x.rule))))),
  section(t.tabs.backlog, some(once.filter((x) => x.rule.backlog).map((x) => item(x)))),
  // Обычно пусто: покупки уже в заметке
  section(t.shop.title, some(s.shop.filter((x) => !x.bought && !x.moved).map((x) => `<li>${esc(x.title)}</li>`))),
  section(t.tabs.notes, some(s.notes.map((x) => `<li><p>${esc(x.text)}</p></li>`))),
  section(t.settings.cats, some(s.cats.map((x) => `<li>${esc(x.name)}</li>`))),
  section(t.day.done, some(done.map((x) => item(x, dateText(localDay(doneAt(x)!, tz), true))))),
].filter(Boolean).join("\n")}
<script type="application/json" id="${ID}">
${embed(copy)}
</script>
</body>
</html>
`;
}
