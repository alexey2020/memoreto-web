/** Хранилище: в IndexedDB лежит только шифротекст, расшифрованное живёт в памяти открытой страницы. */
import { detect, lang, t, useLang, type Lang } from "./lang";
import { blockOrder } from "./blocks";
import { byPlace, inOrder } from "./order";
import { authToken, codeOf, dataKey, formatCode, fromBase64, newCode, newId, open, seal, toBase64, withPassword } from "./crypto";
import { snoozeKey } from "./wake";
import { merge, same } from "./merge";
import type { Spot } from "./sun";
import { checkCopy, kindNames, openCopyPage, readOpenCopy, type Checked, type OpenCopy } from "./opencopy";
import { SETTINGS_ID, type Block, type Category, type Data, type Goal, type Mark, type Note, type Ring, type Shared, type ShopItem, type Snooze, type Task, type WithId } from "./types";

/** Часы этого устройства */
export const DEVICE_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
export const knownZone = (z: string) => { try { new Intl.DateTimeFormat("en", { timeZone: z }); return true; } catch { return false; } };
/** Пояс, по которому считаются дни и напоминания: общий из настроек, а пока его нет — этого устройства */
export let TZ = DEVICE_TZ;

type Bytes = Uint8Array<ArrayBuffer>;
/**
 * srev — версия, которая точно есть на сервере; нет её — запись туда ещё не уходила.
 * Запись изменили после отправки — в sblob лежит серверная версия: с ней сверяемся, объединяя правки.
 */
interface Row { id: string; rev: number; at: number; blob: Bytes; srev?: number; sblob?: Bytes }
/** undo — вернуть всё как было до этого действия; where — показать не под полем, а в этом разделе настроек */
export interface Notice { text: string; undo?: () => void; where?: "cats" | "blocks" }
/** Экраны, у которых есть подсказка */
export const SCREENS = ["day", "goals", "backlog", "notes"] as const;
export type Screen = (typeof SCREENS)[number];

export interface Snapshot {
  status: "loading" | "ready" | "locked" | "failed" | "insecure";
  error: string;
  tasks: WithId<Task>[];
  cats: WithId<Category>[];
  /** Свои блоки дня */
  blocks: WithId<Block>[];
  /** Все блоки дня, встроенные и свои, сверху вниз (blocks.ts) */
  order: string[];
  /** Цели на экране дня скрыты */
  hideGoals: boolean;
  /** Старым делам перенос уже включали (carry.ts) */
  carried: boolean;
  shop: WithId<ShopItem>[];
  goals: WithId<Goal>[];
  /** Новые сверху */
  notes: WithId<Note>[];
  /** дело → срабатывание → отметка */
  marks: Map<string, Map<string, WithId<Mark>>>;
  /** «дело срабатывание» → когда напомнить ещё раз */
  snoozes: Map<string, WithId<Snooze>>;
  /** Включены ли уведомления на этом устройстве */
  bell: { morning: number; error: string } | null;
  /** Синхронизация: null — не включали */
  sync: { on: boolean; state: "ok" | "offline" | "error"; at: number; error: string; /** Остановилась сама, и человек ещё не решил, что с этим делать */ lost?: boolean } | null;
  /** Идёт обмен, и есть что передавать. left — сколько записей осталось отправить, 0 — только получаем */
  moving: { left: number } | null;
  /** Утреннее время, общее для устройств; null — ещё не меняли */
  morning: number | null;
  /** Общий часовой пояс; null — ещё не выбран, каждое устройство живёт по своим часам */
  zone: string | null;
  /** Экраны с открытой подсказкой. У нового человека открыты все; дальше открывает и закрывает их только он сам */
  hints: Screen[];
  /** Код только что создан при знакомстве, и человек ещё не подтвердил, что сохранил его */
  saveCode: boolean;
  /** Показывать фазы Луны, равноденствия и солнцестояния, общая настройка */
  moon: boolean;
  /** Разбирать ли сроки в поле нового дела */
  autoParse: boolean;
  /** Как человек назвал этот Memoreto; пусто — никак */
  place: string;
  /** Место для рассвета и заката, только на этом устройстве; null — выключено */
  spot: Spot | null;
  ring: Ring | null;
  /** Когда последний раз пришла проверка «Send test event» */
  ringTested: number;
  /** Растёт, когда меняются дела, а не сообщения на экране */
  version: number;
  notice: Notice | null;
}

let db: IDBDatabase | undefined;
let key: CryptoKey;
let code = "";
/**
 * Заблокировано: вместо секрета в хранилище лежит код с этой пометкой. Часть от пароля стёрта, без неё ключ не получить.
 * Рядом, в "lock", — запись, зашифрованная настоящим ключом: по ней проверяем введённый пароль.
 */
const LOCKED = ".locked";
const lockedForm = (secret: string) => codeOf(secret) + LOCKED;
const isLocked = (secret: string | undefined) => !!secret?.endsWith(LOCKED);
let entries = new Map<string, Data>();
/** Показано на экране, но ещё не записано */
const pending = new Set<{ changes: [string, Data][] }>();
let version = 0;
let hints: Screen[] = [];
let saveCode = false;
/** Место прежних версий: лежало только на этом устройстве. При запуске переезжает в общие настройки */
let legacySpot: Spot | null = null;
let queue: Promise<unknown> = Promise.resolve();
let snap: Snapshot = { status: "loading", error: "", tasks: [], cats: [], blocks: [], order: blockOrder(undefined, []), hideGoals: false, carried: false, shop: [], goals: [], notes: [], marks: new Map(), snoozes: new Map(), bell: null, sync: null, moving: null, morning: null, zone: null, moon: false, autoParse: false, hints: [], saveCode: false, place: "", spot: null, ring: null, ringTested: 0, version: 0, notice: null };
const listeners = new Set<() => void>();
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("memoreto");

export const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
export const getSnapshot = () => snap;

function emit(patch: Partial<Snapshot> = {}) {
  const tasks: WithId<Task>[] = [];
  const cats: WithId<Category>[] = [];
  const blocks: WithId<Block>[] = [];
  const shop: WithId<ShopItem>[] = [];
  const goals: WithId<Goal>[] = [];
  const notes: WithId<Note>[] = [];
  const marks: Snapshot["marks"] = new Map();
  const snoozes: Snapshot["snoozes"] = new Map();
  let morning: number | null = null;
  let zone: string | null = null;
  let moon = false;
  let autoParse = false;
  let order: unknown;
  let catOrder: unknown;
  let hideGoals = false;
  let carried = false;
  let spot: Spot | null = null;
  let place = "";
  let ring: Ring | null = null;
  for (const [id, data] of entries) {
    if (data.k === "task") tasks.push({ ...data, id });
    else if (data.k === "cat") cats.push({ ...data, id });
    else if (data.k === "block") blocks.push({ ...data, id });
    else if (data.k === "shop") shop.push({ ...data, id });
    else if (data.k === "goal") goals.push({ ...data, id });
    else if (data.k === "note") notes.push({ ...data, id });
    else if (data.k === "set") (morning = data.morning ?? null), (moon = data.moon ?? false), (autoParse = data.autoParse ?? false), (order = data.order), (catOrder = data.catOrder), (hideGoals = data.hideGoals ?? false), (carried = data.carried ?? false), (spot = validSpot(data.spot)), (place = data.place ?? ""), (zone = data.zone && knownZone(data.zone) ? data.zone : null);
    else if (data.k === "ring") ring = data;
    else if (data.k === "snooze") {
      // С двух устройств может прийти по записи об одном и том же: показываем одну, снимаем все (copies)
      const key = snoozeKey(data.task, data.slot);
      if ((snoozes.get(key)?.until ?? 0) < data.until) snoozes.set(key, { ...data, id });
    } else if (data.k === "mark") {
      const slots = marks.get(data.task) ?? new Map<string, WithId<Mark>>();
      if ((slots.get(data.slot)?.at ?? Infinity) > data.at) slots.set(data.slot, { ...data, id });
      marks.set(data.task, slots);
    }
  }
  const byAge = (a: { created: number; id: string }, b: { created: number; id: string }) => a.created - b.created || a.id.localeCompare(b.id);
  snap = { ...snap, tasks: tasks.sort(byPlace), cats: inOrder(catOrder, cats.sort(byAge)), blocks: blocks.sort(byAge), order: blockOrder(order, blocks), hideGoals, carried, shop: shop.sort(byAge), goals: goals.sort(byPlace), notes: notes.sort((a, b) => byAge(b, a)), marks, snoozes, morning, zone, moon, autoParse, hints, saveCode, place, spot, ring, version, ...patch };
  TZ = zone ?? DEVICE_TZ;
  listeners.forEach((fn) => fn());
}

const done = (tx: IDBTransaction) =>
  new Promise<void>((ok, no) => {
    tx.oncomplete = () => ok();
    tx.onabort = tx.onerror = () => no(tx.error);
  });
const result = <T>(req: IDBRequest<T>) =>
  new Promise<T>((ok, no) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });

function connect(): Promise<IDBDatabase> {
  const req = indexedDB.open("memoreto", 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore("records", { keyPath: "id" });
    req.result.createObjectStore("meta");
  };
  return result(req);
}

async function load() {
  const fresh = newCode();
  // Чтение и запись кода — в одной транзакции: две вкладки не создадут два разных
  const tx = db!.transaction(["meta", "records"], "readwrite");
  const finished = done(tx);
  const meta = tx.objectStore("meta");
  const saved = (await result(meta.get("code"))) as string | undefined;
  if (!saved) meta.put(fresh, "code");
  // Кто пользовался страницей до появления языков, остаётся на русском
  const said = (await result(meta.get("lang"))) as Lang | undefined;
  const speak = said ?? (saved ? "ru" : detect());
  if (!said) meta.put(speak, "lang");
  const shown = (await result(meta.get("hints"))) as Screen[] | undefined;
  // Отметка прежних версий: приветствие закрыли
  const met = (await result(meta.get("greeted"))) as boolean | undefined;
  saveCode = !!(await result(meta.get("saveCode")));
  const where = (await result(meta.get("spot"))) as Bytes | undefined;
  const rows = (await result(tx.objectStore("records").getAll())) as Row[];
  // Новый человек тот, у кого здесь ещё ничего нет, кроме, может быть, настроек. Запоминаем: первое дело подсказки не закрывает
  hints = shown ?? (met ?? rows.some((r) => r.id !== SETTINGS_ID) ? [] : [...SCREENS]);
  if (!shown) meta.put(hints, "hints");
  await finished;
  code = saved ?? fresh;
  if (speak !== lang) useLang(speak);
  if (isLocked(code)) {
    // Фоновая часть живёт дольше страницы: расшифрованное и ключ забываем и там
    key = undefined!;
    entries = new Map();
    legacySpot = null;
    version++;
    return;
  }
  key = await dataKey(code);
  // Не прочиталось — просто выключено: место всегда можно узнать снова
  legacySpot = where ? await open<Spot>(key, "spot", 1, where).catch(() => null) : null;
  const list = await Promise.all(rows.map(async (r) => [r.id, await open<Data>(key, r.id, r.rev, r.blob)] as const));
  entries = new Map(list);
  for (const p of pending) for (const [id, data] of p.changes) entries.set(id, data);
  version++;
}

/** Где остановился запуск — чтобы по снимку экрана было понятно, что сломалось */
let step = "";

async function boot() {
  step = t.start.opening;
  db?.close();
  db = await connect();
  step = t.start.reading;
  await load();
}

const describe = (e: unknown) => (e instanceof Error || e instanceof DOMException ? `${e.name}: ${e.message}` : String(e));
/** Хранилище иногда не отвечает вовсе: лучше ошибка, чем вечно пустой экран */
const limited = <T>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(t.start.noAnswer(ms / 1000))), ms))]);

/** Запуск. После сбоя — ещё одна попытка сама, дальше кнопкой «Повторить». Данные при этом не трогаем. */
export async function start() {
  if (!isSecureContext) return emit({ status: "insecure" });
  emit({ status: "loading", error: "" });
  for (let attempt = 1; ; attempt++) {
    try {
      await limited(boot(), 8000);
      break;
    } catch (e) {
      console.error(e);
      if (attempt === 1) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      return emit({ status: "failed", error: `${step} — ${describe(e)}` });
    }
  }
  emit({ status: isLocked(code) ? "locked" : "ready" });
  if (isLocked(code)) return;
  await moveLegacySpot().catch(console.error);
  await moveCatBlocks().catch(console.error);
  await forgetUsage().catch(console.error);
}

/** Блокировку включили или сняли в другой вкладке. Странице проще всего открыться заново: в памяти ничего не останется */
let onLockChange: (() => void) | undefined;
export const watchLock = (fn: () => void) => void (onLockChange = fn);
/** Перед блокировкой: дописать то, что сейчас правят */
const leaveField = () => { if (typeof document !== "undefined") (document.activeElement as HTMLElement | null)?.blur?.(); };

/** Свериться с хранилищем: так ли здесь заблокировано, как там */
export async function checkLock() {
  if (snap.status !== "ready" && snap.status !== "locked") return;
  const was = isLocked(code);
  if (isLocked(await getLocal<string>("code")) === was) return;
  if (!was) leaveField();
  queue = queue.then(async () => {
    if (onLockChange) return onLockChange();
    await load();
    emit({ status: isLocked(code) ? "locked" : "ready" });
  }).catch(fail);
  await queue;
}

channel?.addEventListener("message", () => void (async () => {
  await checkLock();
  if (snap.status !== "ready") return;
  queue = queue.then(async () => {
    // Заблокировали только что: о блокировке придёт своё сообщение
    if (isLocked(await getLocal<string>("code"))) return;
    await load();
    emit();
  }).catch(fail);
  await queue;
})().catch(fail));

/** Убрать ключ с устройства. Неотправленное остаётся в хранилище зашифрованным и уйдёт после разблокировки */
export async function lock(): Promise<void> {
  leaveField();
  const job = queue.then(async () => {
    for (;;) {
      await reloadIfStale();
      if (!hasPassword()) return;
      const probe = await seal(key, "lock", 1, { k: "gone" });
      const tx = db!.transaction("meta", "readwrite");
      const finished = done(tx);
      const meta = tx.objectStore("meta");
      const saved = (await result(meta.get("code"))) as string | undefined;
      const same = saved === code;
      if (same) {
        meta.put(lockedForm(code), "code");
        meta.put(probe, "lock");
        // Показать её нужно до ввода пароля, поэтому, пока заблокировано, она лежит открыто
        meta.put(passwordHint(), "hint");
      }
      await finished;
      if (same || isLocked(saved)) break;
    }
    channel?.postMessage(0);
  });
  queue = job.catch(() => {});
  return job;
}

/** Вернуть ключ по паролю. Сеть не нужна. false — пароль не тот */
export async function unlock(password: string): Promise<boolean> {
  const saved = await getLocal<string>("code");
  // Уже открыли в другой вкладке
  if (!isLocked(saved)) return true;
  const secret = await withPassword(codeOf(saved!), password);
  const probe = await getLocal<Bytes>("lock");
  try {
    await open(await dataKey(secret), "lock", 1, probe!);
  } catch {
    return false;
  }
  const tx = db!.transaction("meta", "readwrite");
  const finished = done(tx);
  const meta = tx.objectStore("meta");
  if ((await result(meta.get("code"))) === saved) {
    meta.put(secret, "code");
    meta.delete("lock");
    meta.delete("hint");
  }
  await finished;
  channel?.postMessage(0);
  return true;
}

function fail(e: unknown) {
  console.error(e);
  emit({ error: t.start.notSaved });
}

const rowsOf = async (ids?: string[]): Promise<Map<string, Row>> => {
  const st = db!.transaction("records").objectStore("records");
  const rows = ids ? await Promise.all(ids.map((id) => result(st.get(id)) as Promise<Row | undefined>)) : ((await result(st.getAll())) as Row[]);
  return new Map(rows.filter((r) => !!r).map((r) => [r.id, r]));
};

/**
 * Записать строки, если с момента чтения (seen) их не изменила другая вкладка. false — изменила, надо повторить.
 * meta пишется вместе с ними: номер последнего изменения не разойдётся с данными.
 */
async function putRows(rows: Row[], seen: Map<string, Row>, meta: Record<string, unknown> = {}): Promise<boolean> {
  const tx = db!.transaction(["records", "meta"], "readwrite");
  const finished = done(tx);
  const st = tx.objectStore("records");
  const saved = (await result(tx.objectStore("meta").get("code"))) as string | undefined;
  const now = await Promise.all(rows.map((r) => result(st.get(r.id)) as Promise<Row | undefined>));
  // Заблокировали в другой вкладке — ключ записей прежний: последнюю правку дописываем
  const clash = (saved !== code && saved !== lockedForm(code)) || now.some((r, i) => r?.rev !== seen.get(rows[i].id)?.rev || r?.srev !== seen.get(rows[i].id)?.srev);
  if (!clash) {
    for (const r of rows) st.put(r);
    for (const [k, v] of Object.entries(meta)) v === undefined ? tx.objectStore("meta").delete(k) : tx.objectStore("meta").put(v, k);
  }
  await finished;
  return !clash;
}

/** Другая вкладка сменила код: наш ключ больше не подходит */
async function reloadIfStale() {
  const saved = await getLocal<string>("code");
  if (saved !== code && saved !== lockedForm(code)) await load();
}
export const ensureCode = () => (queue = queue.then(reloadIfStale).catch(fail)) as Promise<void>;

async function commit(changes: [string, Data][], at: number) {
  const last = new Map(changes);
  for (;;) {
    const seen = await rowsOf([...last.keys()]);
    const rows = await Promise.all([...last].map(async ([id, data]): Promise<Row> => {
      const old = seen.get(id);
      const rev = (old?.rev ?? 0) + 1;
      const clean = old?.srev !== undefined && old.srev === old.rev;
      return { id, rev, at, blob: await seal(key, id, rev, data), ...(old?.srev !== undefined && { srev: old.srev, sblob: clean ? old.blob : old.sblob }) };
    }));
    if (await putRows(rows, seen)) return;
    await reloadIfStale();
  }
}

/** Кому сообщить, что записано новое: синхронизации */
let afterWrite = () => {};
export const onWrite = (fn: () => void) => void (afterWrite = fn);

/** Записать изменения: экран обновляется сразу, шифрование и запись — следом, по очереди */
export function write(changes: [string, Data][], notice: Notice | null = null) {
  const at = Date.now();
  const batch = { changes };
  pending.add(batch);
  for (const [id, data] of changes) entries.set(id, data);
  version++;
  emit({ notice });
  queue = queue
    .then(() => commit(changes, at))
    .then(() => {
      pending.delete(batch);
      channel?.postMessage(0);
      afterWrite();
    })
    .catch((e) => {
      pending.delete(batch);
      fail(e);
    });
  return queue;
}

/** Общие настройки лежат одной записью: меняем своё, остальное оставляем */
export function saveShared(patch: Omit<Shared, "k">) {
  const old = entries.get(SETTINGS_ID);
  return write([[SETTINGS_ID, { ...(old?.k === "set" && old), k: "set", ...patch }]]);
}

/** Просим браузер не стирать дела сам. Окон нет; Firefox вместо ответа спрашивает человека, а по времени и так не стирает — его не просим */
export function keepStorage() {
  const st = navigator.storage;
  if (!st?.persist || /Firefox\//.test(navigator.userAgent)) return;
  void st.persisted().then((yes) => yes || st.persist()).catch(() => {});
}

export const setPlace = (name: string) => saveShared({ place: name.trim() || undefined });

/** Все записи об одном и том же срабатывании: отметки и «отложить» могли поставить с двух устройств */
export const copies = (k: "mark" | "snooze", task: string, slot?: string): string[] =>
  [...entries].filter(([, d]) => d.k === k && d.task === task && (slot === undefined || d.slot === slot)).map(([id]) => id);

// ---------- Для синхронизации (sync.ts) ----------

export interface SyncState {
  on: boolean;
  /** До какого изменения на сервере мы дошли */
  seq: number;
  at: number;
  /** Когда создано хранилище на сервере */
  made: number;
  /** Уведомления этого устройства уже привязаны к общему списку */
  linked?: string;
  /** Отпечаток отправленного списка моментов */
  times: string;
  /** Отпечаток настройки кольца, о которой сервер уже знает */
  ring?: string;
  tested?: number;
  /** Пропуск прежнего хранилища: код сменили, его осталось удалить */
  drop?: string;
  /** Подсказка для пароля, которая сейчас на сервере */
  hint?: string;
  /** Пропуск к подсказке прежнего кода: её тоже осталось удалить */
  dropHint?: string;
  /** Почему синхронизация остановилась сама */
  note?: string;
  /** Человек решил оставить это устройство без синхронизации: больше не напоминаем */
  calm?: boolean;
}
export interface Outgoing { id: string; base: number; rev: number; at: number; blob: string }
export interface Incoming { id: string; rev: number; at: number; blob?: string }

export const hasRecord = (id: string) => entries.has(id);
export const setTested = (ringTested: number) => emit({ ringTested });
export const setSync = (sync: Snapshot["sync"]) => emit({ sync });
export const setMoving = (moving: Snapshot["moving"]) => emit({ moving });
export const currentAuth = () => authToken(code);
/** Дождаться, пока всё показанное на экране будет записано */
export const flushed = () => queue;

/** Столько байт отправляем за раз; хотя бы одну запись — всегда */
const PUSH_BYTES = 1_000_000;

/** Что ещё не ушло на сервер */
export async function unsent(limit: number): Promise<Outgoing[]> {
  await queue;
  let size = 0;
  return [...(await rowsOf()).values()].filter((r) => r.srev !== r.rev).slice(0, limit)
    .filter((r, i) => (size += r.blob.length) <= PUSH_BYTES || !i)
    .map((r) => ({ id: r.id, base: r.srev ?? 0, rev: r.rev, at: r.at, blob: toBase64(r.blob) }));
}

export async function unsentCount(): Promise<number> {
  await queue;
  return [...(await rowsOf()).values()].filter((r) => r.srev !== r.rev).length;
}

/** Принять ответ сервера. Идёт в общей очереди с записью, поэтому с правками на экране не сталкивается. */
export function receive(sent: Outgoing[], accepted: string[], changes: Incoming[], state: SyncState): Promise<void> {
  const forCode = code;
  const job = queue.then(async () => {
    if (forCode !== code) return;
    const ok = new Map(sent.filter((s) => accepted.includes(s.id)).map((s) => [s.id, s]));
    for (;;) {
      const seen = await rowsOf([...new Set([...ok.keys(), ...changes.map((c) => c.id)])]);
      const out = new Map<string, Row>();
      for (const [id, s] of ok) {
        const row = seen.get(id);
        if (!row) continue;
        // Пока запись летела, её могли изменить снова: тогда отправленная версия становится общей
        out.set(id, row.rev === s.rev ? { id, rev: row.rev, at: row.at, blob: row.blob, srev: s.rev } : { ...row, srev: s.rev, sblob: fromBase64(s.blob) });
      }
      let changed = false;
      for (const c of changes) {
        if (!c.blob) continue;
        const row = out.get(c.id) ?? seen.get(c.id);
        // Версия старше известной — сервер отдал устаревшее, назад не откатываемся
        if (row?.srev !== undefined && c.rev <= row.srev) continue;
        const blob = fromBase64(c.blob);
        const theirs = { data: await open<Data>(key, c.id, c.rev, blob), at: c.at };
        changed = true;
        const clean: Row = { id: c.id, rev: c.rev, at: c.at, blob, srev: c.rev };
        if (!row || row.srev === row.rev) {
          out.set(c.id, clean);
          continue;
        }
        const ours = { data: await open<Data>(key, row.id, row.rev, row.blob), at: row.at };
        const base = row.srev !== undefined && row.sblob ? await open<Data>(key, row.id, row.srev, row.sblob) : null;
        const data = merge(base, ours, theirs);
        if (same(data, theirs.data)) {
          out.set(c.id, clean);
          continue;
        }
        const rev = Math.max(row.rev, c.rev) + 1;
        out.set(c.id, { id: c.id, rev, at: Math.max(ours.at, theirs.at), blob: await seal(key, c.id, rev, data), srev: c.rev, sblob: blob });
      }
      if (!(await putRows([...out.values()], seen, { sync: state }))) {
        await reloadIfStale();
        if (forCode !== code) return;
        continue;
      }
      if (changed) {
        await load();
        emit();
        channel?.postMessage(0);
      }
      return;
    }
  });
  queue = job.catch(() => {});
  return job;
}

/** Забыть, что уже есть на сервере: хранилище там новое или его удалили */
export function forgetServer(state: SyncState): Promise<void> {
  const job = queue.then(async () => {
    const tx = db!.transaction(["records", "meta"], "readwrite");
    const finished = done(tx);
    const st = tx.objectStore("records");
    for (const { id, rev, at, blob } of (await result(st.getAll())) as Row[]) st.put({ id, rev, at, blob });
    tx.objectStore("meta").put(state, "sync");
    await finished;
  });
  queue = job.catch(() => {});
  return job;
}

/**
 * Перейти на другой код: все дела перешифровать им и считать ещё не отправленными.
 * skip — записи, которые с собой не берём.
 */
export function switchCode(next: string, state: SyncState, skip: string[] = []): Promise<void> {
  const job = queue.then(async () => {
    const nextKey = await dataKey(next);
    for (;;) {
      const seen = await rowsOf();
      const rows: Row[] = [];
      for (const r of seen.values()) {
        const data = await open<Data>(key, r.id, r.rev, r.blob);
        if (data.k === "gone" || skip.includes(r.id)) continue;
        rows.push({ id: r.id, rev: 1, at: r.at, blob: await seal(nextKey, r.id, 1, data) });
      }
      const where = legacySpot && (await seal(nextKey, "spot", 1, legacySpot));
      const tx = db!.transaction(["records", "meta"], "readwrite");
      const finished = done(tx);
      const st = tx.objectStore("records");
      // Пока меняли код, нажали «Заблокировать»: новый секрет не записываем, иначе он отменил бы блокировку
      if (isLocked((await result(tx.objectStore("meta").get("code"))) as string | undefined)) {
        await finished;
        throw new Error(t.lock.title);
      }
      const now = (await result(st.getAll())) as Row[];
      const clash = now.length !== seen.size || now.some((r) => seen.get(r.id)?.rev !== r.rev);
      if (!clash) {
        st.clear();
        for (const r of rows) st.put(r);
        tx.objectStore("meta").put(next, "code");
        tx.objectStore("meta").put(state, "sync");
        if (where) tx.objectStore("meta").put(where, "spot");
      }
      await finished;
      if (!clash) break;
    }
    await load();
    emit({ notice: null });
    channel?.postMessage(0);
  });
  queue = job.catch(() => {});
  return job;
}

export const setBell = (bell: Snapshot["bell"]) => emit({ bell });
export const setNotice = (notice: Notice | null) => emit({ notice });

/** Как записи выглядят сейчас — чтобы действие можно было отменить */
export const before = (ids: string[]): [string, Data][] => ids.map((id) => [id, entries.get(id) ?? { k: "gone" }]);

/** Настройки этого устройства: в резервную копию и на другие устройства не попадают */
export const getLocal = async <T>(name: string) => (await result(db!.transaction("meta").objectStore("meta").get(name))) as T | undefined;
export async function setLocal(name: string, value: unknown) {
  const tx = db!.transaction("meta", "readwrite");
  const finished = done(tx);
  if (value === undefined) tx.objectStore("meta").delete(name);
  else tx.objectStore("meta").put(value, name);
  await finished;
}

/** Открыть или закрыть подсказку экрана */
export async function setHint(screen: Screen, show: boolean) {
  hints = hints.filter((x) => x !== screen);
  if (show) hints.push(screen);
  emit();
  await setLocal("hints", hints);
  channel?.postMessage(0);
}

/** Место для рассвета и заката, общее для всех устройств; null — забыть его */
export const setSpot = (next: Spot | null) => saveShared({ spot: next ?? undefined });
export const setAutoParse = (on: boolean) => saveShared({ autoParse: on });
export const setHideGoals = (on: boolean) => saveShared({ hideGoals: on || undefined });

/** Место из чужих данных проверяем: сломанное — как будто его нет */
const validSpot = (x: unknown): Spot | null => {
  const s = x as Spot | undefined;
  return s && Number.isFinite(s.lat) && Number.isFinite(s.lon) && Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180 ? { lat: s.lat, lon: s.lon } : null;
};

/** Место, которое прежние версии хранили только здесь, — в общие настройки. Если общее уже есть, оно главнее */
/**
 * На тестовой версии 22–24.12.2026 блоком дня становилась категория. Теперь блок — сам по себе: заводим его под тем же именем,
 * дела остаются в нём и в своей категории. Номер блока — из номера категории, чтобы два устройства не завели два.
 */
async function moveCatBlocks() {
  const old = snap.cats.filter((c) => (c as { block?: boolean }).block);
  if (!old.length) return;
  const blockId = (cat: string) => `b10c${cat.slice(4)}`;
  await write([
    ...old.flatMap(({ id, name, color, created }): [string, Data][] => [[id, { k: "cat", name, color, created }], [blockId(id), { k: "block", name, created }]]),
    ...snap.tasks.filter((x) => !x.block && old.some((c) => c.id === x.cat)).map(({ id, ...x }): [string, Data] => [id, { ...x, block: blockId(x.cat!) }]),
  ]);
}

/** Анонимной статистики больше нет: стираем и то, что устройство помнило для неё — когда заходили и чем пользовались */
async function forgetUsage() {
  for (const name of ["visit", "used"]) if ((await getLocal(name)) !== undefined) await setLocal(name, undefined);
}

async function moveLegacySpot() {
  const old = legacySpot;
  if (!old) return;
  if (!snap.spot) await setSpot(old);
  legacySpot = null;
  await setLocal("spot", undefined);
}

/** Просьба сохранить код не пропадает ни от первого дела, ни от перезагрузки — только по кнопке */
export async function askToSaveCode(ask: boolean) {
  saveCode = ask;
  emit();
  await setLocal("saveCode", ask || undefined);
  channel?.postMessage(0);
}

/** Сменить язык: на экране сразу, в других вкладках и в фоновой части — из хранилища */
export async function setLang(next: Lang) {
  useLang(next);
  emit({ notice: null });
  await setLocal("lang", next);
  channel?.postMessage(0);
}

export const accessCode = () => formatCode(codeOf(code));
/** Код вместе с частью от пароля: по нему узнаём, к тому ли подключаемся */
export const currentSecret = () => code;
export const hasPassword = () => code.includes(".") && !isLocked(code);
/** Подсказка для нынешнего пароля; нет её или пароля — пустая строка */
export function passwordHint(): string {
  const set = entries.get(SETTINGS_ID);
  const hint = set?.k === "set" ? set.hint : undefined;
  return hasPassword() && hint?.code === codeOf(code) ? String(hint.text) : "";
}
export const setPasswordHint = (text: string) => saveShared({ hint: text ? { text, code: codeOf(code) } : undefined });
/** Подсказка на экране блокировки */
export const lockedHint = async () => (await getLocal<string>("hint")) ?? "";
export const lockedNow = async () => isLocked(await getLocal<string>("code"));

/** Резервная копия: страница, которую прочитает любой. Без кода синхронизации, секретов кольца и следов удалённого. */
export async function makeBackup(): Promise<string> {
  await queue;
  const at = await rowsOf();
  // Файл не зашифрован: места в нём нет, его всегда можно узнать снова; подсказки для пароля нет, при ней лежит код
  const records = [...entries].filter(([, d]) => d.k !== "gone" && d.k !== "ring").map(([id, data]) => ({ id, at: at.get(id)?.at ?? Date.now(), data: data.k === "set" ? { ...data, spot: undefined, hint: undefined } : data }));
  const copy: OpenCopy = { app: "memoreto", open: 1, made: new Date().toISOString(), names: kindNames(), records };
  return openCopyPage(snap, copy, TZ);
}

export class BackupError extends Error {}

/** Что восстановится из файла: показываем до того, как заменить нынешние записи */
export function readBackup(text: string): Checked {
  const copy = readOpenCopy(text);
  if (!copy) throw new BackupError(t.settings.notBackup);
  if (copy.open > 1) throw new BackupError(t.settings.newerCopy);
  const checked = checkCopy(copy);
  if (copy.records.length && !checked.records.length) throw new BackupError(t.settings.allBroken);
  return checked;
}

/** Восстановить проверенную копию. Код синхронизации берём новый: прежнего в ней нет. */
export async function restoreBackup(copy: Checked): Promise<number> {
  const next = newCode();
  const nextKey = await dataKey(next);
  // В копии места нет: нынешнее остаётся
  // Код новый и без пароля: подсказка, если её положила в копию прежняя версия, не нужна
  const records = copy.records.map((r) => (r.id === SETTINGS_ID && r.data.k === "set" ? { ...r, data: { ...r.data, hint: undefined, spot: r.data.spot ?? snap.spot ?? undefined } } : r));
  if (snap.spot && !records.some((r) => r.id === SETTINGS_ID)) records.push({ id: SETTINGS_ID, at: Date.now(), data: { k: "set", spot: snap.spot } });
  return replaceAll(next, await Promise.all(records.map(async ({ id, at, data }) => ({ id, rev: 1, at, blob: await seal(nextKey, id, 1, data) }))));
}

/** Заменить всё содержимое. Сюда доходят только проверенные записи */
async function replaceAll(next: string, rows: Row[]): Promise<number> {
  await queue;
  const where = legacySpot && (await seal(await dataKey(next), "spot", 1, legacySpot));
  const tx = db!.transaction(["meta", "records"], "readwrite");
  const finished = done(tx);
  if (where) tx.objectStore("meta").put(where, "spot");
  tx.objectStore("records").clear();
  for (const r of rows) tx.objectStore("records").put(r);
  tx.objectStore("meta").put(next, "code");
  // Код мог стать другим: синхронизацию после восстановления включают заново
  tx.objectStore("meta").delete("sync");
  tx.objectStore("meta").delete("brought");
  tx.objectStore("meta").delete("saveCode");
  await finished;
  await load();
  emit({ notice: null, error: "", sync: null });
  channel?.postMessage(0);
  return snap.tasks.length;
}

/** Что сделать перед стиранием: выключить уведомления, пока известен их секрет */
let beforeErase = async () => {};
export const onErase = (fn: () => Promise<void>) => void (beforeErase = fn);

/** Стереть всё в этом браузере, вместе с ключом */
export async function eraseAll() {
  await beforeErase();
  await queue;
  const tx = db!.transaction(["meta", "records"], "readwrite");
  const finished = done(tx);
  tx.objectStore("records").clear();
  tx.objectStore("meta").clear();
  tx.objectStore("meta").put(lang, "lang");
  await finished;
  await load();
  emit({ notice: null, error: "", sync: null });
  channel?.postMessage(0);
}

export { newId };
