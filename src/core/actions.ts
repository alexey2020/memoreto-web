/** Действия с делами. Под полем пишем, что сделано; notice.undo возвращает записи как были */
import { focusQuarter, IN_FOCUS, inFocus } from "./goals";
import { isEvent, ONCE, slotKey, slotsOf, stacks, type Line } from "./day";
import { backlogTop, distinct, insert, reorder } from "./order";
import { carried } from "./carry";
import { t } from "./lang";
import { dayParts, fmtDay, fmtMinutes, localDay, localMinutes, localToUtc, matchesDay, parseDate, weekStart, type Rule } from "./schedule";
import { before, copies, getSnapshot, newId, saveShared, setNotice, TZ, write, type Notice } from "./store";
import { same } from "./merge";
import { snoozeKey } from "./wake";
import { dateText, describeRule, weekRange } from "./words";
import type { Data, Goal, Note, Task, WithId } from "./types";

export { TZ };
export const nowParts = () => ({ day: localDay(Date.now(), TZ), min: localMinutes(Date.now(), TZ) });

const plain = ({ id: _, ...task }: WithId<Task>): Task => task;

/** Дату и время набирают по цифре: правки одного дела подряд отменяются вместе */
const TOGETHER = 3000;
let last: { notice: Notice; key?: string; at: number; back: Map<string, { was: Data; now: Data }> } | null = null;
/** Сообщение о действии с отменой */
function told(changes: [string, Data][], text: string, { key, where }: { key?: string; where?: Notice["where"] } = {}): Notice {
  const more = key && last?.key === key && last.notice === getSnapshot().notice && Date.now() - last.at < TOGETHER ? last.back : undefined;
  const back = new Map(more);
  const now = new Map(changes);
  for (const [id, was] of before([...now.keys()])) back.set(id, { was: more?.get(id)?.was ?? was, now: now.get(id)! });
  const notice: Notice = {
    text, where,
    undo: () => {
      // Запись успели изменить с другого устройства — ту правку не затираем
      const fresh = new Map(before([...back.keys()]));
      void write([...back].filter(([id, x]) => same(fresh.get(id), x.now)).map(([id, x]) => [id, x.was]));
    },
  };
  last = { notice, key, at: Date.now(), back };
  return notice;
}
const change = (changes: [string, Data][], text: string, more?: Parameters<typeof told>[2]) => write(changes, told(changes, text, more));

export const cap = (x: string) => x[0].toUpperCase() + x.slice(1);

export function dayName(day: number, today: number): string {
  if (day === today) return t.date.today;
  if (day === today + 1) return t.date.tomorrow;
  if (day === today - 1) return t.date.yesterday;
  return dateText(day, dayParts(day).y !== dayParts(today).y);
}

/** «завтра в 09:00», «на неделе», «в бэклоге», «По пн в 09:00»; с концом события — «завтра в 10:00–19:00» */
export function whenText(rule: Rule, today: number, end?: string): string {
  const till = end && rule.times?.length === 1 ? `–${end}` : "";
  if (rule.backlog) return t.when.backlog;
  if (rule.week) return parseDate(rule.date)! <= weekStart(today) ? t.when.thisWeek : t.when.week(weekRange(parseDate(rule.date)!));
  if (rule.type !== "once") return describeRule(rule) + till;
  return dayName(parseDate(rule.date)!, today) + (rule.times ? t.rule.times(rule.times) + till : "");
}

/** Несколько дел разом. first — номер первого, если он нужен заранее */
export function addTasks(list: { title: string; rule: Rule; end?: string }[], cat?: string, first = newId(), goal?: string, block?: string) {
  // Просим браузер не выбрасывать наши данные при нехватке места
  void navigator.storage?.persist?.().catch(() => {});
  const at = Date.now();
  const tops = backlogTop(getSnapshot().tasks, list.length);
  const when = new Set(list.map((x) => whenText(x.rule, nowParts().day, x.end)));
  return change(
    list.map(({ title, rule, end }, i) => [i ? newId() : first, { k: "task", title: title.slice(0, 300), rule: end ? rule : carried(rule, nowParts().day), est: null, ...(end && { event: true, end }), created: at + i, ...(rule.backlog && { pos: tops[i] }), ...(cat && { cat }), ...(goal && { goal }), ...(block && { block }) }]),
    list.length === 1 ? t.did.added(list[0].title, [...when][0]) : t.did.addedMany(list.length, when.size === 1 ? [...when][0] : ""),
  );
}
export const addTask = (title: string, rule: Rule, cat?: string) => addTasks([{ title, rule }], cat);

/** Текст названия и заметки отменяют в самом поле, поэтому о каждой букве не сообщаем. Карточка могла дописать время уже после удаления дела — не воскрешаем его */
export function editTask(task: WithId<Task>, patch: Partial<Task>) {
  if (!getSnapshot().tasks.some((x) => x.id === task.id)) return Promise.resolve();
  const changes: [string, Data][] = [[task.id, { ...plain(task), ...patch }]];
  return "title" in patch || "note" in patch ? write(changes) : change(changes, t.did.changed(task.title), { key: `edit ${task.id}` });
}

/** Сделать событием или снова делом. Событие стоит на своём дне: то, что ждало отметки с прошлых дней или дня не имело, встаёт на сегодня */
export function setEvent(task: WithId<Task>, on: boolean, late = false) {
  const r = task.rule;
  const today = on && (r.week || r.backlog || (late && r.type === "once"));
  return change([[task.id, { ...plain(task), event: on || undefined, ...(!on && { rule: carried(r, nowParts().day) }), ...(today && { rule: onDay(r, nowParts().day), pos: r.backlog ? undefined : task.pos }) }]], t.did.changed(task.title));
}

/** Поставить дело в видимом списке на место to */
export function moveTask(list: WithId<Task>[], id: string, to: number) {
  const now = new Map(getSnapshot().tasks.map((x) => [x.id, x]));
  // Пока тянули, список мог измениться с другого устройства: берём свежие записи, удалённые не воскрешаем
  const [tasks, at] = distinct(list, id, to);
  const fresh = tasks.flatMap((x) => now.get(x.id) ?? []);
  const changes = reorder(fresh, id, Math.min(at, fresh.length - 1)).map(([x, pos]): [string, Data] => [x, { ...plain(now.get(x)!), pos }]);
  if (changes.length) void write(changes, told(changes, t.did.moved(now.get(id)!.title)));
}

/** Переложили в другой блок того же дня: patch — что от этого меняется в деле, spot — место в списке, куда положили */
export function place(task: WithId<Task>, patch: Partial<Task>, spot?: { list: WithId<Task>[]; to: number }) {
  const now = new Map(getSnapshot().tasks.map((x) => [x.id, x]));
  if (!now.has(task.id)) return;
  const [rows, at] = spot ? distinct(spot.list, task.id, spot.to) : [];
  const places = new Map(rows && insert(rows.flatMap((x) => now.get(x.id) ?? []), task.id, at!));
  const changes: [string, Data][] = [[task.id, { ...plain(now.get(task.id)!), ...patch, pos: places.get(task.id) ?? task.pos }]];
  for (const [id, pos] of places) if (id !== task.id) changes.push([id, { ...plain(now.get(id)!), pos }]);
  void change(changes, t.did.moved(task.title));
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
export const unsnooze = (line: Pick<Line, "task" | "slot">) => change(dropSnoozes(line.task.id, line.slot), t.did.changed(line.task.title));
export const clock = (ms: number) => fmtMinutes(localMinutes(ms, TZ));

/** Начатые сегодня разы дела, кроме slot. Вчерашние уже не в счёт */
function begun(task: Task, slot: string) {
  const rest = Object.entries(task.started ?? {}).filter(([x, at]) => x !== slot && localDay(at, TZ) === nowParts().day);
  return rest.length ? Object.fromEntries(rest) : undefined;
}
/** Дело в работе. Отметка «сделано» начало не стирает: снимут её — дело снова в работе */
export const begin = ({ task, slot }: Pick<Line, "task" | "slot">) =>
  change([[task.id, { ...plain(task), started: { ...begun(task, slot), [slot]: Date.now() } }]], t.did.started(task.title));
export const unbegin = ({ task, slot }: Pick<Line, "task" | "slot">) =>
  change([[task.id, { ...plain(task), started: begun(task, slot) }]], t.did.changed(task.title));

/** Перенести один раз повторяющегося дела на день; на его собственный день — значит, вернуть. Отложенное напоминание о нём больше не нужно */
export function moveSlot(task: WithId<Task>, slot: string, day: number) {
  const { [slot]: _was, ...rest } = task.moved ?? {};
  const moved = slot.slice(0, 10) === fmtDay(day) ? rest : { ...rest, [slot]: fmtDay(day) };
  const changes: [string, Data][] = [[task.id, { ...plain(task), moved: Object.keys(moved).length ? moved : undefined, ...(day > nowParts().day && { started: begun(task, slot) }) }], ...dropSnoozes(task.id, slot)];
  return change(changes, `${task.title} — ${dayName(day, nowParts().day)}`);
}

/** Новое расписание. У разового дела старая отметка снимается: его запланировали заново. spot — куда положили в новом списке. */
export function schedule(task: WithId<Task>, rule: Rule, spot?: { list: WithId<Task>[]; to: number }, extra?: Partial<Task>) {
  // Карточка могла дописать время уже после удаления дела — не воскрешаем его
  if (!getSnapshot().tasks.some((x) => x.id === task.id)) return Promise.resolve();
  // В бэклог — наверх; из бэклога — на обычное место по времени создания
  const pos = !!rule.backlog === !!task.rule.backlog ? task.pos : rule.backlog ? backlogTop(getSnapshot().tasks)[0] : undefined;
  // Дело получило день или перестало повторяться — перенос включён, как у нового
  if (!isEvent(task) && (task.rule.week || task.rule.backlog || task.rule.type !== "once")) rule = carried(rule, nowParts().day);
  const now = new Map(getSnapshot().tasks.map((x) => [x.id, x]));
  const [rows, at] = spot ? distinct(spot.list, task.id, spot.to) : [];
  const places = new Map(rows && insert(rows.flatMap((x) => now.get(x.id) ?? []), task.id, at!));
  // Дело только что стало ежемесячным или ежегодным «до отметки»: прежние разы никто не обещал отмечать, кроме недавнего
  const since = !stacks(rule) ? undefined : stacks(task.rule) && rule.type === task.rule.type ? task.since : nowParts().day - 31;
  // Перенесённые разы остаются, пока дело повторяется так же
  const moved = rule.type !== "once" && rule.type === task.rule.type ? task.moved : undefined;
  // Отложили начатое дело или сменили повтор — оно больше не в работе
  const stays = rule.type === "once" ? task.rule.type === "once" && !rule.week && !rule.backlog && parseDate(rule.date)! <= nowParts().day
    : same({ ...rule, carry: undefined }, { ...task.rule, carry: undefined });
  const changes: [string, Data][] = [[task.id, { ...plain(task), rule, since, moved, started: stays ? task.started : undefined, pos: places.get(task.id) ?? pos, ...extra }]];
  // Между соседями не было промежутка: они чуть сдвинулись
  for (const [id, pos] of places) if (id !== task.id) changes.push([id, { ...plain(now.get(id)!), pos }]);
  changes.push(...copies("mark", task.id, ONCE).map((id): [string, Data] => [id, { k: "gone" }]));
  changes.push(...dropSnoozes(task.id));
  return change(changes, `${task.title} — ${whenText(rule, nowParts().day, isEvent({ ...task, rule }) ? task.end : undefined)}`, { key: `when ${task.id}` });
}

export type Repeat = "once" | "daily" | "days" | "weekly" | "monthly" | "yearly";

/** Сменить повтор из карточки. Считаем от дня, на котором дело стоит, а не от сегодня: оно остаётся на своём месте, и карточка не закрывается */
export function setRepeat({ task, slot }: Pick<Line, "task" | "slot">, kind: Repeat) {
  const r = task.rule;
  const today = nowParts().day;
  const day = r.week || r.backlog ? today : parseDate(r.type === "once" ? r.date : task.moved?.[slot] ?? slot.slice(0, 10)) ?? today;
  const date = fmtDay(day);
  const base: Partial<Rule> = { ...(r.times?.length ? { times: r.times } : { allDay: true }), ...(r.carry && (r.type !== "once" || kind === "once") && { carry: true }) };
  const rules: Record<Repeat, Rule> = {
    once: { type: "once", date, ...base },
    daily: { type: "daily", every: 1, ...base },
    days: { type: "daily", every: 2, start: date, ...base },
    weekly: { type: "weekly", days: [dayParts(day).wd], ...base },
    monthly: { type: "monthly", days: [dayParts(day).d], ...base },
    yearly: { type: "yearly", date, ...base },
  };
  const extra: Partial<Task> = {};
  // Разовое дело записали на прошедшее время, а повтор раньше записи не показываем: считаем записанным с того дня, место в списке прежнее
  if (r.type === "once" && kind !== "once" && !isEvent(task) && localToUtc(day, slotsOf(task)[0] ?? 24 * 60 - 1, TZ) < task.created) {
    extra.created = localToUtc(day, 0, TZ);
    extra.pos = task.pos ?? task.created;
  }
  const rule = rules[kind];
  // Просроченное стояло на сегодня. У повтора переноса нет, но этот раз остаётся здесь же
  if (r.type === "once" && r.carry && kind !== "once" && !isEvent(task) && day < today && !matchesDay(rule, today)) extra.moved = { [slotKey(day, slotsOf({ ...task, rule }).at(-1) ?? null)]: fmtDay(today) };
  return schedule(task, rule, undefined, extra);
}

/** Перенести разовое дело целиком на день. Время сохраняется. */
export const onDay = (rule: Rule, day: number): Rule => ({
  type: "once",
  date: fmtDay(day),
  ...(rule.times?.length ? { times: rule.times } : { allDay: true }),
  ...(rule.carry && { carry: true }),
});

export function toggle(line: Pick<Line, "task" | "slot">) {
  const { task, slot } = line;
  const marks = copies("mark", task.id, slot);
  if (marks.length) return change(marks.map((id) => [id, { k: "gone" }]), t.did.undone(task.title));
  return change([[newId(), { k: "mark", task: task.id, slot, at: Date.now() }], ...dropSnoozes(task.id, slot)], t.did.done(task.title));
}

/** Отметить сделанным после анимации. За эти полсекунды дело могли удалить или отметить с другого устройства */
export function finish({ task: { id }, slot }: { task: { id: string }; slot: string }) {
  const task = getSnapshot().tasks.find((x) => x.id === id);
  return task && !copies("mark", id, slot).length ? toggle({ task, slot }) : Promise.resolve();
}

export function removeTask(task: WithId<Task>) {
  return change([task.id, ...copies("mark", task.id), ...copies("snooze", task.id)].map((id) => [id, { k: "gone" }]), t.did.removed(task.title));
}

/** Отметить разы повторяющегося дела удалёнными */
const dropSlots = (task: string, slots: string[]): [string, Data][] => slots.flatMap((slot) => [
  ...[...copies("mark", task, slot), ...copies("snooze", task, slot)].map((id): [string, Data] => [id, { k: "gone" }]),
  [newId(), { k: "mark", task, slot, at: Date.now(), off: true }] as [string, Data],
]);

/** Когда был или будет этот раз; время — если их в дне несколько */
export function slotText({ task, slot }: Pick<Line, "task" | "slot">): string {
  const day = dateText(parseDate(slot.slice(0, 10))!);
  return slotsOf(task).length > 1 ? t.date.at(day, slot.slice(11)) : day;
}

/** Удалить один раз повторяющегося дела */
export const removeOne = (line: Pick<Line, "task" | "slot">) =>
  change(dropSlots(line.task.id, [line.slot]), t.did.removed(`${line.task.title} — ${slotText(line)}`));

/** Удалить этот раз и все следующие: повтор заканчивается, прошлое остаётся */
export function removeNext({ task, slot }: Pick<Line, "task" | "slot">) {
  const day = parseDate(slot.slice(0, 10))!;
  const today = slotsOf(task).map((min) => slotKey(day, min));
  const marks = getSnapshot().marks.get(task.id);
  const born = slotKey(localDay(task.created, TZ), localMinutes(task.created, TZ));
  // Раньше ничего не было — оставлять нечего. Событие видно и в прошлом
  let past = isEvent(task) || today.some((x) => x < slot && x >= born) || [...(marks?.values() ?? [])].some((m) => !m.off && m.slot < slot);
  for (let d = localDay(task.created, TZ); d < day && !past; d++) past = matchesDay(task.rule, d);
  if (!past) return removeTask(task);
  const later = [...getSnapshot().snoozes.values()].filter((x) => x.task === task.id && x.slot > slot).flatMap((x) => dropSnoozes(task.id, x.slot));
  // Последний день — этот, а его разы отмечены удалёнными: иначе дело «до отметки» вернуло бы в список прошлый раз
  const drop = dropSlots(task.id, [...new Set([slot, ...today.filter((x) => x > slot)])]);
  // Будущий раз могли уже перенести на другой день: он тоже уходит
  const moved = task.moved && Object.fromEntries(Object.entries(task.moved).filter(([x]) => x <= slot));
  const changes = new Map<string, Data>([[task.id, { ...plain(task), moved, rule: { ...task.rule, end: fmtDay(day) } }], ...later, ...drop]);
  return change([...changes], t.did.removedNext(task.title, slotText({ task, slot })));
}

export const addNote = (text: string) => change([[newId(), { k: "note", text, created: Date.now() }]], t.did.addedNote);
export const editNote = (n: WithId<Note>, text: string) => write([[n.id, { k: "note", text, created: n.created }]]);
export const removeNote = (n: WithId<Note>) => change([[n.id, { k: "gone" }]], t.did.removedNote);

export const saveCategory = (id: string, name: string, color: string, created = Date.now()) => write([[id, { k: "cat", name, color, created }]]);
export function removeCategory(id: string) {
  const name = getSnapshot().cats.find((x) => x.id === id)?.name ?? "";
  const used = getSnapshot().tasks.filter((x) => x.cat === id);
  return change([[id, { k: "gone" }], ...used.map((x): [string, Data] => [x.id, { ...plain(x), cat: undefined }])], t.did.removed(name), { where: "cats" });
}

/** Поставить категорию на место to среди всех */
export function moveCategory(id: string, to: number) {
  const catOrder = getSnapshot().cats.map((x) => x.id).filter((x) => x !== id);
  catOrder.splice(to, 0, id);
  void saveShared({ catOrder });
}

export const saveBlock = (id: string, name: string, created = Date.now()) => write([[id, { k: "block", name, created }]]);
/** Дела остаются: без блока они стоят в «В течение дня» */
export function removeBlock(id: string) {
  const name = getSnapshot().blocks.find((x) => x.id === id)?.name ?? "";
  const own = getSnapshot().tasks.filter((x) => x.block === id);
  return change([[id, { k: "gone" }], ...own.map((x): [string, Data] => [x.id, { ...plain(x), block: undefined }])], t.did.removed(name), { where: "blocks" });
}
/** Поставить блок дня на место to среди всех */
export function moveBlock(id: string, to: number) {
  const order = getSnapshot().order.filter((x) => x !== id);
  order.splice(to, 0, id);
  void saveShared({ order });
}

// ---------- Цели ----------

const bare = ({ id: _, ...goal }: WithId<Goal>): Goal => goal;
const goalNow = (id: string) => getSnapshot().goals.find((g) => g.id === id);
export const focusFull = (year: number) => getSnapshot().goals.filter((g) => g.year === year && inFocus(g)).length >= IN_FOCUS;

export function addGoal(title: string, year: number, id = newId()) {
  void navigator.storage?.persist?.().catch(() => {});
  return change([[id, { k: "goal", title: title.slice(0, 300), year, created: Date.now() }]], t.did.goalAdded(title));
}
/** Карточка могла дописать текст уже после удаления цели — не воскрешаем её */
export function editGoal(id: string, patch: Partial<Goal>) {
  const g = goalNow(id);
  return g ? write([[id, { ...bare(g), ...patch }]]) : Promise.resolve();
}
export const focusGoal = (id: string, on: boolean) => {
  const g = goalNow(id);
  return g ? change([[id, { ...bare(g), focus: on ? focusQuarter(g.year, nowParts().day) : undefined, done: undefined }]], t.did.changed(g.title)) : Promise.resolve();
};
/** Новый квартал, цели в фокусе те же */
export function keepFocus(year: number) {
  const focus = focusQuarter(year, nowParts().day);
  const own = getSnapshot().goals.filter((g) => g.year === year && inFocus(g));
  return change(own.map((g) => [g.id, { ...bare(g), focus }]), t.did.changed(own.map((g) => g.title).join(", ")));
}
export function reachGoal(id: string) {
  const g = goalNow(id);
  return g ? change([[id, { ...bare(g), focus: undefined, done: Date.now() }]], t.did.reached(g.title)) : Promise.resolve();
}
export function carryGoal(id: string, year: number) {
  const g = goalNow(id);
  return g ? change([[id, { ...bare(g), year, focus: undefined }]], t.did.goalMoved(g.title, year)) : Promise.resolve();
}
export function moveGoal(list: WithId<Goal>[], id: string, to: number) {
  const fresh = list.flatMap((x) => goalNow(x.id) ?? []);
  const changes = reorder(fresh, id, Math.min(to, fresh.length - 1)).map(([x, pos]): [string, Data] => [x, { ...bare(goalNow(x)!), pos }]);
  if (changes.length) void write(changes, told(changes, t.did.moved(goalNow(id)!.title)));
}
/** Дела остаются, только без пометки */
export function removeGoal(g: WithId<Goal>) {
  const own = getSnapshot().tasks.filter((x) => x.goal === g.id);
  return change([[g.id, { k: "gone" }], ...own.map((x): [string, Data] => [x.id, { ...plain(x), goal: undefined }])], t.did.removed(g.title));
}
export { newId, setNotice };
