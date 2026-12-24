/** Действия с делами. Итог виден на месте, отдельно о нём не сообщаем и отмены нет: что сделано, то сделано. */
import { focusQuarter, IN_FOCUS, inFocus } from "./goals";
import { isEvent, ONCE, slotKey, slotsOf, stacks, type Line } from "./day";
import { backlogTop, distinct, insert, reorder } from "./order";
import { carried } from "./carry";
import { t } from "./lang";
import { dayParts, fmtDay, fmtMinutes, localDay, localMinutes, localToUtc, matchesDay, parseDate, weekStart, type Rule } from "./schedule";
import { copies, getSnapshot, newId, saveShared, setNotice, TZ, write as save } from "./store";
import { featuresOf, used } from "./usage";
import { snoozeKey } from "./wake";
import { dateText, describeRule, weekRange } from "./words";
import type { Data, Goal, Note, Task, WithId } from "./types";

export { TZ };
export const nowParts = () => ({ day: localDay(Date.now(), TZ), min: localMinutes(Date.now(), TZ) });

const plain = ({ id: _, ...task }: WithId<Task>): Task => task;

/** Записать то, что человек сделал сам. Перестановка и импорт сюда не относятся: по ним не понять, чем пользуются. */
function write(changes: [string, Data][]) {
  const saved = save(changes);
  used(...featuresOf(changes, getSnapshot().tasks));
  return saved;
}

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
  const saved = write(
    list.map(({ title, rule, end }, i) => [i ? newId() : first, { k: "task", title: title.slice(0, 300), rule: end ? rule : carried(rule, nowParts().day), est: null, ...(end && { event: true, end }), created: at + i, ...(rule.backlog && { pos: tops[i] }), ...(cat && { cat }), ...(goal && { goal }), ...(block && { block }) }]),
  );
  // После записи: первое дело закрывает приветствие, а до этого ничего не считаем
  if (list.length > 1) used("many");
  return saved;
}
export const addTask = (title: string, rule: Rule, cat?: string) => addTasks([{ title, rule }], cat);

export const editTask = (task: WithId<Task>, patch: Partial<Task>) => write([[task.id, { ...plain(task), ...patch }]]);

/** Сделать событием или снова делом. Событие стоит на своём дне: то, что ждало отметки с прошлых дней или дня не имело, встаёт на сегодня */
export function setEvent(task: WithId<Task>, on: boolean, late = false) {
  const r = task.rule;
  const today = on && (r.week || r.backlog || (late && r.type === "once"));
  return write([[task.id, { ...plain(task), event: on || undefined, ...(!on && { rule: carried(r, nowParts().day) }), ...(today && { rule: onDay(r, nowParts().day), pos: r.backlog ? undefined : task.pos }) }]]);
}

/** Поставить дело в видимом списке на место to */
export function moveTask(list: WithId<Task>[], id: string, to: number) {
  const now = new Map(getSnapshot().tasks.map((x) => [x.id, x]));
  // Пока тянули, список мог измениться с другого устройства: берём свежие записи, удалённые не воскрешаем
  const [tasks, at] = distinct(list, id, to);
  const fresh = tasks.flatMap((x) => now.get(x.id) ?? []);
  const changes = reorder(fresh, id, Math.min(at, fresh.length - 1)).map(([x, pos]): [string, Data] => [x, { ...plain(now.get(x)!), pos }]);
  if (changes.length) void save(changes);
}

/** Переложили в другой блок того же дня: patch — что от этого меняется в деле, spot — место в списке, куда положили */
export function place(task: WithId<Task>, patch: Partial<Task>, spot?: { list: WithId<Task>[]; to: number }) {
  const now = new Map(getSnapshot().tasks.map((x) => [x.id, x]));
  if (!now.has(task.id)) return;
  const [rows, at] = spot ? distinct(spot.list, task.id, spot.to) : [];
  const places = new Map(rows && insert(rows.flatMap((x) => now.get(x.id) ?? []), task.id, at!));
  const changes: [string, Data][] = [[task.id, { ...plain(now.get(task.id)!), ...patch, pos: places.get(task.id) ?? task.pos }]];
  for (const [id, pos] of places) if (id !== task.id) changes.push([id, { ...plain(now.get(id)!), pos }]);
  write(changes);
}

/** Снять «отложено»: со всех срабатываний дела или с одного */
const dropSnoozes = (task: string, slot?: string): [string, Data][] =>
  copies("snooze", task, slot).map((id) => [id, { k: "gone" }]);

/** Напомнить об этом срабатывании позже. Само дело остаётся на своём месте. */
export function snooze(line: Pick<Line, "task" | "slot">, minutes: number) {
  const { task, slot } = line;
  const until = Math.ceil(Date.now() / 60_000 + minutes) * 60_000;
  const id = getSnapshot().snoozes.get(snoozeKey(task.id, slot))?.id ?? newId();
  return write([[id, { k: "snooze", task: task.id, slot, until }]]);
}
export const unsnooze = (line: Pick<Line, "task" | "slot">) => write(dropSnoozes(line.task.id, line.slot));
export const clock = (ms: number) => fmtMinutes(localMinutes(ms, TZ));

/** Перенести один просроченный раз повторяющегося дела на день. Отложенное напоминание о нём больше не нужно */
export function moveSlot(task: WithId<Task>, slot: string, day: number) {
  const changes: [string, Data][] = [[task.id, { ...plain(task), moved: { ...task.moved, [slot]: fmtDay(day) } }], ...dropSnoozes(task.id, slot)];
  return write(changes);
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
  const changes: [string, Data][] = [[task.id, { ...plain(task), rule, since, moved, pos: places.get(task.id) ?? pos, ...extra }]];
  // Между соседями не было промежутка: они чуть сдвинулись
  for (const [id, pos] of places) if (id !== task.id) changes.push([id, { ...plain(now.get(id)!), pos }]);
  changes.push(...copies("mark", task.id, ONCE).map((id): [string, Data] => [id, { k: "gone" }]));
  changes.push(...dropSnoozes(task.id));
  return write(changes);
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
  if (marks.length) return write(marks.map((id) => [id, { k: "gone" }]));
  return write([[newId(), { k: "mark", task: task.id, slot, at: Date.now() }], ...dropSnoozes(task.id, slot)]);
}

/** Отметить сделанным после анимации. За эти полсекунды дело могли удалить или отметить с другого устройства */
export function finish({ task: { id }, slot }: { task: { id: string }; slot: string }) {
  const task = getSnapshot().tasks.find((x) => x.id === id);
  return task && !copies("mark", id, slot).length ? toggle({ task, slot }) : Promise.resolve();
}

export function removeTask(task: WithId<Task>) {
  return write([task.id, ...copies("mark", task.id), ...copies("snooze", task.id)].map((id) => [id, { k: "gone" }]));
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
  write(dropSlots(line.task.id, [line.slot]));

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
  const changes = new Map<string, Data>([[task.id, { ...plain(task), rule: { ...task.rule, end: fmtDay(day) } }], ...later, ...drop]);
  return write([...changes]);
}

export const addNote = (text: string) => write([[newId(), { k: "note", text, created: Date.now() }]]);
export const editNote = (n: WithId<Note>, text: string) => write([[n.id, { k: "note", text, created: n.created }]]);
export const removeNote = (n: WithId<Note>) => write([[n.id, { k: "gone" }]]);

export const saveCategory = (id: string, name: string, color: string, created = Date.now()) => write([[id, { k: "cat", name, color, created }]]);
export function removeCategory(id: string) {
  const used = getSnapshot().tasks.filter((x) => x.cat === id);
  return write([[id, { k: "gone" }], ...used.map((x): [string, Data] => [x.id, { ...plain(x), cat: undefined }])]);
}

export const saveBlock = (id: string, name: string, created = Date.now()) => write([[id, { k: "block", name, created }]]);
/** Дела остаются: без блока они стоят в «В течение дня» */
export function removeBlock(id: string) {
  const own = getSnapshot().tasks.filter((x) => x.block === id);
  return write([[id, { k: "gone" }], ...own.map((x): [string, Data] => [x.id, { ...plain(x), block: undefined }])]);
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
  return write([[id, { k: "goal", title: title.slice(0, 300), year, created: Date.now() }]]);
}
/** Карточка могла дописать текст уже после удаления цели — не воскрешаем её */
export function editGoal(id: string, patch: Partial<Goal>) {
  const g = goalNow(id);
  return g ? write([[id, { ...bare(g), ...patch }]]) : Promise.resolve();
}
export const focusGoal = (id: string, on: boolean) => {
  const g = goalNow(id);
  return g ? editGoal(id, { focus: on ? focusQuarter(g.year, nowParts().day) : undefined, done: undefined }) : Promise.resolve();
};
/** Новый квартал, цели в фокусе те же */
export function keepFocus(year: number) {
  const focus = focusQuarter(year, nowParts().day);
  return write(getSnapshot().goals.filter((g) => g.year === year && inFocus(g)).map((g) => [g.id, { ...bare(g), focus }]));
}
export function reachGoal(id: string) {
  const g = goalNow(id);
  return g ? write([[id, { ...bare(g), focus: undefined, done: Date.now() }]]) : Promise.resolve();
}
export function carryGoal(id: string, year: number) {
  const g = goalNow(id);
  return g ? write([[id, { ...bare(g), year, focus: undefined }]]) : Promise.resolve();
}
export function moveGoal(list: WithId<Goal>[], id: string, to: number) {
  const fresh = list.flatMap((x) => goalNow(x.id) ?? []);
  const changes = reorder(fresh, id, Math.min(to, fresh.length - 1)).map(([x, pos]): [string, Data] => [x, { ...bare(goalNow(x)!), pos }]);
  if (changes.length) void save(changes);
}
/** Дела остаются, только без пометки */
export function removeGoal(g: WithId<Goal>) {
  const own = getSnapshot().tasks.filter((x) => x.goal === g.id);
  return write([[g.id, { k: "gone" }], ...own.map((x): [string, Data] => [x.id, { ...plain(x), goal: undefined }])]);
}
export { newId, setNotice };
