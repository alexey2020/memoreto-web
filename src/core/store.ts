/** Хранилище: в IndexedDB лежит только шифротекст, расшифрованное живёт в памяти открытой страницы. */
import { detect, lang, t, useLang, type Lang } from "./lang";
import { byPlace } from "./order";
import { authToken, dataKey, formatCode, fromBase64, newCode, newId, open, seal, toBase64 } from "./crypto";
import { snoozeKey } from "./wake";
import { merge, same } from "./merge";
import { openCopyPage, readOpenCopy, validRecord, type OpenCopy } from "./opencopy";
import { SETTINGS_ID, type Category, type Data, type Mark, type Neuro, type PraiseMode, type Ring, type Shared, type ShopItem, type Snooze, type Task, type WithId } from "./types";

type Bytes = Uint8Array<ArrayBuffer>;
/**
 * srev — версия, которая точно есть на сервере; нет её — запись туда ещё не уходила.
 * Запись изменили после отправки — в sblob лежит серверная версия: с ней сверяемся, объединяя правки.
 */
interface Row { id: string; rev: number; at: number; blob: Bytes; srev?: number; sblob?: Bytes }
/** soft — длинная фраза, можно в две строки */
export interface Notice { text: string; undo?: () => void; soft?: boolean }
export interface Snapshot {
  status: "loading" | "ready" | "failed" | "insecure";
  error: string;
  tasks: WithId<Task>[];
  cats: WithId<Category>[];
  shop: WithId<ShopItem>[];
  /** дело → срабатывание → отметка */
  marks: Map<string, Map<string, WithId<Mark>>>;
  /** «дело срабатывание» → когда напомнить ещё раз */
  snoozes: Map<string, WithId<Snooze>>;
  /** Включены ли уведомления на этом устройстве */
  bell: { morning: number; error: string } | null;
  /** Синхронизация: null — не включали */
  sync: { on: boolean; state: "ok" | "offline" | "error"; at: number; error: string } | null;
  /** Идёт обмен, и есть что передавать. left — сколько записей осталось отправить, 0 — только получаем */
  moving: { left: number } | null;
  /** Утреннее время, общее для устройств; null — ещё не меняли */
  morning: number | null;
  /** Как часто хвалить после отметки. Хвалит Claude, поэтому без согласия на него — «выключена» */
  praise: PraiseMode;
  /** Включённые нейрофункции */
  neuro: Neuro[];
  /** Первое знакомство: здесь ещё ничего нет и приветствие не закрывали */
  welcome: boolean;
  /** Код только что создан при знакомстве, и человек ещё не подтвердил, что сохранил его */
  saveCode: boolean;
  /** Анонимная статистика (usage.ts) */
  stats: boolean;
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
let entries = new Map<string, Data>();
/** Показано на экране, но ещё не записано */
const pending = new Set<{ changes: [string, Data][] }>();
let version = 0;
let greeted = false;
let saveCode = false;
let queue: Promise<unknown> = Promise.resolve();
let snap: Snapshot = { status: "loading", error: "", tasks: [], cats: [], shop: [], marks: new Map(), snoozes: new Map(), bell: null, sync: null, moving: null, morning: null, praise: "off", neuro: [], stats: true, welcome: false, saveCode: false, ring: null, ringTested: 0, version: 0, notice: null };
const listeners = new Set<() => void>();
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("memoreto");

export const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
export const getSnapshot = () => snap;

function emit(patch: Partial<Snapshot> = {}) {
  const tasks: WithId<Task>[] = [];
  const cats: WithId<Category>[] = [];
  const shop: WithId<ShopItem>[] = [];
  const marks: Snapshot["marks"] = new Map();
  const snoozes: Snapshot["snoozes"] = new Map();
  let morning: number | null = null;
  let praise: PraiseMode = "off";
  let neuro: Neuro[] = [];
  let stats = true;
  let own = 0;
  let ring: Ring | null = null;
  for (const [id, data] of entries) {
    // Выбор на экране приветствия его не закрывает
    if (data.k !== "set") own++;
    if (data.k === "task") tasks.push({ ...data, id });
    else if (data.k === "cat") cats.push({ ...data, id });
    else if (data.k === "shop") shop.push({ ...data, id });
    else if (data.k === "set") (morning = data.morning ?? null), (neuro = data.neuro ?? []), (praise = neuro.includes("praise") ? data.praise ?? "sometimes" : "off"), (stats = data.stats ?? true);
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
  snap = { ...snap, tasks: tasks.sort(byPlace), cats: cats.sort(byAge), shop: shop.sort(byAge), marks, snoozes, morning, praise, neuro, stats, welcome: !own && !greeted, saveCode, ring, version, ...patch };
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
  greeted = !!(await result(meta.get("greeted")));
  saveCode = !!(await result(meta.get("saveCode")));
  const rows = (await result(tx.objectStore("records").getAll())) as Row[];
  await finished;
  code = saved ?? fresh;
  if (speak !== lang) useLang(speak);
  key = await dataKey(code);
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
  emit({ status: "ready" });
}

channel?.addEventListener("message", () => {
  if (snap.status !== "ready") return;
  queue = queue.then(async () => {
    await load();
    emit();
  }).catch(fail);
});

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
  const clash = saved !== code || now.some((r, i) => r?.rev !== seen.get(rows[i].id)?.rev || r?.srev !== seen.get(rows[i].id)?.srev);
  if (!clash) {
    for (const r of rows) st.put(r);
    for (const [k, v] of Object.entries(meta)) v === undefined ? tx.objectStore("meta").delete(k) : tx.objectStore("meta").put(v, k);
  }
  await finished;
  return !clash;
}

/** Другая вкладка сменила код: наш ключ больше не подходит */
async function reloadIfStale() {
  if ((await getLocal<string>("code")) !== code) await load();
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
  /** Почему синхронизация остановилась сама */
  note?: string;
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

/** Что ещё не ушло на сервер */
export async function unsent(limit: number): Promise<Outgoing[]> {
  await queue;
  return [...(await rowsOf()).values()].filter((r) => r.srev !== r.rev).slice(0, limit)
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
      const tx = db!.transaction(["records", "meta"], "readwrite");
      const finished = done(tx);
      const st = tx.objectStore("records");
      const now = (await result(st.getAll())) as Row[];
      const clash = now.length !== seen.size || now.some((r) => seen.get(r.id)?.rev !== r.rev);
      if (!clash) {
        st.clear();
        for (const r of rows) st.put(r);
        tx.objectStore("meta").put(next, "code");
        tx.objectStore("meta").put(state, "sync");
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

/** Как записи выглядят сейчас — чтобы изменение можно было отменить */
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

/** Приветствие прочитано */
export async function closeWelcome() {
  greeted = true;
  emit();
  await setLocal("greeted", true);
  channel?.postMessage(0);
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

export const accessCode = () => formatCode(code);

/** Резервная копия: страница, которую прочитает любой. Без кода синхронизации, секретов кольца и следов удалённого. */
export async function makeBackup(): Promise<string> {
  await queue;
  const at = await rowsOf();
  const records = [...entries].filter(([, d]) => d.k !== "gone" && d.k !== "ring").map(([id, data]) => ({ id, at: at.get(id)?.at ?? Date.now(), data }));
  const copy: OpenCopy = { app: "memoreto", open: 1, made: new Date().toISOString(), records };
  return openCopyPage(snap, copy, Intl.DateTimeFormat().resolvedOptions().timeZone);
}

export class BackupError extends Error {}

/** Восстановить из резервной копии. Сначала проверяем её целиком, и только потом пишем. Код синхронизации берём новый: прежнего в ней нет. */
export async function restoreBackup(text: string): Promise<number> {
  const copy = readOpenCopy(text);
  if (!copy?.records.every(validRecord)) throw new BackupError(t.settings.notBackup);
  const next = newCode();
  const nextKey = await dataKey(next);
  return replaceAll(next, await Promise.all(copy.records.map(async ({ id, at, data }) => ({ id, rev: 1, at, blob: await seal(nextKey, id, 1, data) }))));
}

/** Заменить всё содержимое. Сюда доходят только проверенные записи */
async function replaceAll(next: string, rows: Row[]): Promise<number> {
  await queue;
  const tx = db!.transaction(["meta", "records"], "readwrite");
  const finished = done(tx);
  tx.objectStore("records").clear();
  for (const r of rows) tx.objectStore("records").put(r);
  tx.objectStore("meta").put(next, "code");
  // Код мог стать другим: синхронизацию после восстановления включают заново
  tx.objectStore("meta").delete("sync");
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
