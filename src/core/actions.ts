/** Действия с делами. Каждое можно отменить: notice.undo возвращает записи как были. */
import { ONCE, type Line } from "./day";
import { backlogTop, insert, reorder } from "./order";
import { firstDay } from "./parse";
import { t } from "./lang";
import { askPraise } from "./neuro";
import { readyPraise, shouldPraise } from "./praise";
import { dayParts, fmtDay, fmtMinutes, localDay, localMinutes, parseDate, weekStart, type Rule } from "./schedule";
import { before, copies, getSnapshot, newId, setNotice, write as save, type Notice } from "./store";
import { featuresOf, used } from "./usage";
import { snoozeKey } from "./wake";
import { dateText, describeRule, weekRange } from "./words";
import type { Data, Task, WithId } from "./types";

export const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const nowParts = () => ({ day: localDay(Date.now(), TZ), min: localMinutes(Date.now(), TZ) });

const plain = ({ id: _, ...task }: WithId<Task>): Task => task;

/** Записать то, что человек сделал сам. Перестановка и импорт сюда не относятся: по ним не понять, чем пользуются. */
function write(changes: [string, Data][], notice: Notice | null = null) {
  const saved = save(changes, notice);
  used(...featuresOf(changes, getSnapshot().tasks));
  return saved;
}

function change(changes: [string, Data][], text: string, soft = false) {
  const old = before(changes.map(([id]) => id));
  return write(changes, { text, soft, undo: () => void save(old) });
}

export function dayName(day: number, today: number): string {
  if (day === today) return t.date.today;
  if (day === today + 1) return t.date.tomorrow;
  if (day === today - 1) return t.date.yesterday;
  return dateText(day, dayParts(day).y !== dayParts(today).y);
}

/** «завтра в 09:00», «на неделе», «в бэклоге», «По пн в 09:00» */
export function whenText(rule: Rule, today: number): string {
  if (rule.backlog) return t.when.backlog;
  if (rule.week) return parseDate(rule.date)! <= weekStart(today) ? t.when.thisWeek : t.when.week(weekRange(parseDate(rule.date)!));
  if (rule.type !== "once") return describeRule(rule);
  return dayName(parseDate(rule.date)!, today) + (rule.times ? t.rule.times(rule.times) : "") + (rule.carry ? t.rule.carry : "");
}

/** Когда дело появится — словами, для строки под полем */
function placed(rule: Rule): string {
  const { day, min } = nowParts();
  const first = rule.type === "once" ? null : firstDay(rule, day, min);
  return whenText(rule, day) + (first !== null ? t.when.first(dayName(first, day)) : "");
}

/** Несколько дел разом: одна запись в истории, одна «Отменить». first — номер первого, если он нужен заранее */
export function addTasks(list: { title: string; rule: Rule; est?: number; nag?: boolean }[], cat?: string, first = newId()) {
  // Просим браузер не выбрасывать наши данные при нехватке места
  void navigator.storage?.persist?.().catch(() => {});
  const at = Date.now();
  const when = new Set(list.map((x) => placed(x.rule)));
  const tops = backlogTop(getSnapshot().tasks, list.length);
  const saved = change(
    list.map(({ title, rule, est, nag }, i) => [i ? newId() : first, { k: "task", title: title.slice(0, 300), rule, est: est ?? null, created: at + i, ...(rule.backlog && { pos: tops[i] }), ...(cat && { cat }), ...(nag && { nag }) }]),
    list.length === 1 ? t.did.added(list[0].title, [...when][0]) : t.did.addedMany(list.length, when.size === 1 ? [...when][0] : ""),
  );
  // После записи: первое дело закрывает приветствие, а до этого ничего не считаем
  if (list.length > 1) used("many");
  return saved;
}
export const addTask = (title: string, rule: Rule, cat?: string) => addTasks([{ title, rule }], cat);

export const editTask = (task: WithId<Task>, patch: Partial<Task>) => write([[task.id, { ...plain(task), ...patch }]]);

/** Поставить дело в видимом списке на место to */
export function moveTask(list: WithId<Task>[], id: string, to: number) {
  const now = new Map(getSnapshot().tasks.map((x) => [x.id, x]));
  // Пока тянули, список мог измениться с другого устройства: берём свежие записи, удалённые не воскрешаем
  const fresh = list.flatMap((x) => now.get(x.id) ?? []);
  const changes = reorder(fresh, id, Math.min(to, fresh.length - 1)).map(([x, pos]): [string, Data] => [x, { ...plain(now.get(x)!), pos }]);
  if (changes.length) void save(changes);
}

/** Снять «отложено»: со всех срабатываний дела или с одного */
const dropSnoozes = (task: string, slot?: string): [string, Data][] =>
  copies("snooze", task, slot).map((id) => [id, { k: "gone" }]);

/** Напомнить об этом срабатывании позже. Само дело остаётся на своём месте. */
export function snooze(line: Pick<Line, "task" | "slot">, minutes: number) {
  const { task, slot } = line;
  const until = Math.ceil(Date.now() / 60_000 + minutes) * 60_000;
  const id = getSnapshot().snoozes.get(snoozeKey(task.id, slot))?.id ?? newId();
  return change([[id, { k: "snooze", task: task.id, slot, until }]], t.did.remind(clock(until), task.title));
}
export const unsnooze = (line: Pick<Line, "task" | "slot">) => write(dropSnoozes(line.task.id, line.slot));
export const clock = (ms: number) => fmtMinutes(localMinutes(ms, TZ));

/** Новое расписание. У разового дела старая отметка снимается: его запланировали заново. spot — куда положили в новом списке. */
export function schedule(task: WithId<Task>, rule: Rule, spot?: { list: WithId<Task>[]; to: number }) {
  // Карточка могла дописать время уже после удаления дела — не воскрешаем его
  if (!getSnapshot().tasks.some((x) => x.id === task.id)) return Promise.resolve();
  // В бэклог — наверх; из бэклога — на обычное место по времени создания
  const pos = !!rule.backlog === !!task.rule.backlog ? task.pos : rule.backlog ? backlogTop(getSnapshot().tasks)[0] : undefined;
  const now = new Map(getSnapshot().tasks.map((x) => [x.id, x]));
  const places = new Map(spot && insert(spot.list.flatMap((x) => now.get(x.id) ?? []), task.id, spot.to));
  const changes: [string, Data][] = [[task.id, { ...plain(task), rule, pos: places.get(task.id) ?? pos }]];
  // Между соседями не было промежутка: они чуть сдвинулись
  for (const [id, pos] of places) if (id !== task.id) changes.push([id, { ...plain(now.get(id)!), pos }]);
  changes.push(...copies("mark", task.id, ONCE).map((id): [string, Data] => [id, { k: "gone" }]));
  changes.push(...dropSnoozes(task.id));
  return change(changes, `${task.title} — ${whenText(rule, nowParts().day)}`);
}

/** Перенести разовое дело целиком на день. Время сохраняется. */
export const onDay = (rule: Rule, day: number): Rule => ({
  type: "once",
  date: fmtDay(day),
  ...(rule.times?.length ? { times: rule.times } : { allDay: true }),
  ...(rule.carry && { carry: true }),
});

/** Сначала видно «Сделано», похвала приходит на то же место, если там ещё стоит эта отметка */
async function praiseLater(task: WithId<Task>, slot: string) {
  const shown = getSnapshot().notice;
  const text = await askPraise(task, slot, TZ);
  if (text) used("neuro");
  if (text === "" || !shown || getSnapshot().notice !== shown) return;
  setNotice({ ...shown, text: text ?? readyPraise(), soft: true });
}

export function toggle(line: Pick<Line, "task" | "slot">) {
  const { task, slot } = line;
  const marks = copies("mark", task.id, slot);
  if (marks.length) return write(marks.map((id) => [id, { k: "gone" }]));
  const kind = shouldPraise(getSnapshot().praise);
  const neuro = kind && navigator.onLine;
  const saved = change([[newId(), { k: "mark", task: task.id, slot, at: Date.now() }], ...dropSnoozes(task.id, slot)], kind && !neuro ? readyPraise() : t.did.done(task.title), kind && !neuro);
  if (neuro) void praiseLater(task, slot);
  else if (kind) used("praise");
  return saved;
}

export function removeTask(task: WithId<Task>) {
  return change([task.id, ...copies("mark", task.id), ...copies("snooze", task.id)].map((id) => [id, { k: "gone" }]), t.did.removed(task.title));
}

export const addShop = (titles: string[]) => {
  const at = Date.now();
  return write(titles.map((title, i) => [newId(), { k: "shop", title, bought: false, created: at + i }]));
};
export const toggleShop = (id: string) => {
  const x = getSnapshot().shop.find((i) => i.id === id);
  if (x) void write([[id, { k: "shop", title: x.title, bought: !x.bought, created: x.created }]]);
};
export const clearBought = () => {
  const ids = getSnapshot().shop.filter((i) => i.bought).map((i) => i.id);
  return change(ids.map((id) => [id, { k: "gone" }]), t.did.clearedBought(ids.length));
};

export const saveCategory = (id: string, name: string, color: string, created = Date.now()) => write([[id, { k: "cat", name, color, created }]]);
export function removeCategory(id: string, name: string) {
  const used = getSnapshot().tasks.filter((x) => x.cat === id);
  return change([[id, { k: "gone" }], ...used.map((x): [string, Data] => [x.id, { ...plain(x), cat: undefined }])], t.did.removedCat(name));
}
export { newId, setNotice };
