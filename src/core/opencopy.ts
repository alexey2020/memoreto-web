/**
 * Открытая копия — обычная веб-страница: человек читает её в любом браузере без Memoreto,
 * а внутри лежат те же данные в JSON, из которых Memoreto восстановит всё точно.
 * Код синхронизации и секреты кольца сюда не попадают (store.ts).
 */
import { ONCE } from "./day";
import { fmtEstimate } from "./estimate";
import { lang, t } from "./lang";
import { fmtMinutes, localDay, localMinutes, parseDate } from "./schedule";
import type { Snapshot } from "./store";
import type { Data, Task, WithId } from "./types";
import { dateText, describeRule } from "./words";

export interface OpenRecord { id: string; at: number; data: Data }
export interface OpenCopy { app: "memoreto"; open: 1; made: string; records: OpenRecord[] }

const ID = "memoreto-data";
const esc = (x: string) => x.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** «<» внутри данных закрыл бы тег раньше времени */
const embed = (x: OpenCopy) => JSON.stringify(x, null, 1).replace(/</g, "\\u003c");

/** Данные из страницы или из отдельного JSON; null — это не открытая копия */
export function readOpenCopy(text: string): OpenCopy | null {
  const m = new RegExp(`<script type="application/json" id="${ID}">([\\s\\S]*?)</script>`).exec(text);
  try {
    const x = JSON.parse(m ? m[1] : text) as OpenCopy;
    return x?.app === "memoreto" && x.open === 1 && Array.isArray(x.records) ? x : null;
  } catch {
    return null;
  }
}

/** Запись целая: испорченную лучше заметить до того, как сотрём нынешние */
export function validRecord(r: OpenRecord): boolean {
  const d = r?.data as Data | undefined;
  if (!/^[0-9a-f]{32}$/.test(r?.id) || !Number.isFinite(r.at) || !d) return false;
  if (d.k === "task") {
    try { describeRule(d.rule); } catch { return false; }
    if (d.rule.type === "once" && !d.rule.backlog && parseDate(d.rule.date) === null) return false;
    return typeof d.title === "string" && Number.isFinite(d.created);
  }
  if (d.k === "mark" || d.k === "snooze") return typeof d.task === "string" && typeof d.slot === "string";
  if (d.k === "cat") return typeof d.name === "string" && typeof d.color === "string";
  return d.k === "shop" ? typeof d.title === "string" : d.k === "set";
}

export function openCopyPage(s: Snapshot, copy: OpenCopy, tz: string): string {
  const cat = new Map(s.cats.map((c) => [c.id, c.name]));
  const item = (x: WithId<Task>, when = "", extra = "") => {
    const small = [when, cat.get(x.cat ?? "") ?? "", x.est ? fmtEstimate(x.est) : "", x.nag ? t.add.nag : "", extra].filter(Boolean).join(" · ");
    return `<li>${x.star ? "★ " : ""}${esc(x.title)}${small && ` <small>${esc(small)}</small>`}${x.note ? `<p>${esc(x.note)}</p>` : ""}</li>`;
  };
  const list = (items: string[]) => `<ul>\n${items.join("\n")}\n</ul>`;
  const section = (title: string, body: string) => (body ? `<h2>${esc(title)}</h2>\n${body}` : "");

  const doneAt = (x: WithId<Task>) => s.marks.get(x.id)?.get(ONCE)?.at;
  const once = s.tasks.filter((x) => x.rule.type === "once" && doneAt(x) === undefined);
  const byDay = new Map<string, { day: number; items: [number, string][] }>();
  for (const x of once.filter((x) => !x.rule.backlog)) {
    const day = parseDate(x.rule.date)!;
    const name = x.rule.week ? describeRule(x.rule) : dateText(day, true);
    const group = byDay.get(name) ?? { day, items: [] };
    // Время — началом строки; остальное о сроке — словами
    const when = x.rule.week || x.rule.allDay ? "" : x.rule.times?.length ? x.rule.times.join(", ") : describeRule(x.rule);
    const [h, m] = (x.rule.times?.[0] ?? "").split(":").map(Number);
    group.items.push([x.rule.times?.length ? h * 60 + m : -1, item(x, when, x.rule.carry ? t.card.carry : "")]);
    byDay.set(name, group);
  }
  const days = [...byDay].sort((a, b) => a[1].day - b[1].day)
    .map(([name, g]) => `<h3>${esc(name)}</h3>\n${list(g.items.sort((a, b) => a[0] - b[0]).map((x) => x[1]))}`).join("\n");
  const some = (xs: string[]) => (xs.length ? list(xs) : "");
  const done = s.tasks.filter((x) => doneAt(x) !== undefined).sort((a, b) => doneAt(b)! - doneAt(a)!);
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
  section(c.tasks, days),
  section(c.repeat, some(s.tasks.filter((x) => x.rule.type !== "once").map((x) => item(x, describeRule(x.rule))))),
  section(t.tabs.backlog, some(once.filter((x) => x.rule.backlog).map((x) => item(x)))),
  section(t.tabs.shop, some([...s.shop.filter((x) => !x.bought), ...s.shop.filter((x) => x.bought)].map((x) => `<li>${esc(x.title)}${x.bought ? ` <small>${esc(c.bought)}</small>` : ""}</li>`))),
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
