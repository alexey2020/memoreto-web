/**
 * Обмен с сервером: отправить своё, забрать чужое, повторять, пока обе стороны не сойдутся.
 * На сервер уходит только шифротекст; правки объединяет устройство (merge.ts).
 */
import { t } from "./lang";
import { newCode, readCode, authToken } from "./crypto";
import { accessCode, currentAuth, ensureCode, forgetServer, getLocal, getSnapshot, onWrite, receive, setLocal, setMoving, setSync, setTested, subscribe, switchCode, unsent, unsentCount, type Incoming, type SyncState } from "./store";
import { renewKeys, takeMail, type Mail } from "./ring";
import { RING_ID, SETTINGS_ID } from "./types";
import { wakeTimes } from "./wake";

interface Reply { created: boolean; made: number; accepted: string[]; changes: Incoming[]; seq: number; more: boolean; bells: number; mail?: Mail[]; tested?: number }
/** Часть настроек уведомлений этого устройства, нужная здесь; целиком — в bell.ts */
interface BellLocal { token: string; morning: number; sent: string }

const BATCH = 100;
const fresh = (made: number): SyncState => ({ on: true, seq: 0, at: 0, times: "", made });

class Offline extends Error {}
class Missing extends Error {}

async function call(auth: string, method: string, path = "", body?: object): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`/api/sync${path}`, { method, headers: { Authorization: `Bearer ${auth}`, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
  } catch {
    throw new Offline(t.sync.errOffline);
  }
  if (res.status === 404) throw new Missing(t.sync.errMissing);
  if (res.status === 429) throw new Error(t.sync.errBusy);
  if (res.status === 507) throw new Error(t.sync.errFull);
  if (!res.ok) throw new Error(t.sync.errServer(res.status));
  return res;
}
const exchange = async (auth: string, body: object) => (await call(auth, "POST", "", body)).json() as Promise<Reply>;

/** Одновременно синхронизируется одна вкладка или фоновая часть, остальные ждут */
const alone = <T>(fn: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request("memoreto-sync", fn) as Promise<T>) : fn());

async function silentBell() {
  const b = await getLocal<BellLocal>("bell");
  if (b) await setLocal("bell", { ...b, sent: "" });
  afterReset();
}
/** Список моментов на сервере пропал или стал отдельным: уведомлениям пора отправить его заново */
let afterReset = () => {};
export const onBellReset = (fn: () => void) => void (afterReset = fn);

async function stop(note = "") {
  await forgetServer({ on: false, seq: 0, at: 0, times: "", made: 0, note });
  setSync({ on: false, state: "ok", at: 0, error: note });
  await silentBell();
}

/** Мгновенный обмен тоже должен быть заметен */
const SHOW_MS = 500;
let since = 0;
let hide: ReturnType<typeof setTimeout> | undefined;
function moving(left: number) {
  clearTimeout(hide);
  const now = getSnapshot().moving;
  if (!now) since = Date.now();
  if (now?.left !== left) setMoving({ left });
}
function settled() {
  if (!getSnapshot().moving) return;
  clearTimeout(hide);
  hide = setTimeout(() => setMoving(null), Math.max(0, since + SHOW_MS - Date.now()));
}

/** Полный обмен. Вызывать только внутри alone. */
const pass = () => run().finally(settled);

async function run(): Promise<void> {
  await ensureCode();
  let state = await getLocal<SyncState>("sync");
  if (!state?.on) return;
  const auth = await currentAuth();
  let bells = 0;
  let ack: string[] = [];
  for (let n = 0; ; n++) {
    // Каждый круг что-то продвигает; столько кругов значит, что устройство и сервер не сойдутся
    if (n > 400) throw new Error(t.sync.errLoop);
    const push = await unsent(BATCH);
    // Связи не было — не мигаем при каждой попытке: покажем, когда сервер ответит
    const quiet = n === 0 && getSnapshot().sync?.state !== "ok";
    const left = push.length < BATCH ? push.length : await unsentCount();
    if (left && !quiet) moving(left);
    const r: Reply = await exchange(auth, { since: state.seq, push, ack }).catch(async (e) => {
      if (e instanceof Missing) await stop(t.sync.stopped);
      throw e;
    });
    if (r.made !== state.made) {
      // Хранилище создали заново: прежние пометки «уже на сервере» неверны
      state = { ...fresh(r.made), ...(state.drop && { drop: state.drop }) };
      await forgetServer(state);
      continue;
    }
    bells = r.bells;
    if (push.length || r.more || r.changes.some((c) => c.blob)) moving(Math.max(0, left - push.length));
    state = { ...state, seq: r.seq, at: Date.now(), note: undefined };
    if (r.tested && r.tested !== state.tested) state = { ...state, tested: r.tested };
    await receive(push, r.accepted, r.changes, state);
    if (state.tested && getSnapshot().ringTested !== state.tested) setTested(state.tested);
    // Подтверждаем записи с кольца, только когда сами дела уже на сервере: на следующем круге после отправки
    const clean = !(await unsent(1)).length;
    const waiting = (r.mail ?? []).filter((m) => !ack.includes(m.id));
    const taken = r.more ? [] : await takeMail(waiting);
    if (clean && taken.length && !(await unsent(1)).length) ack = taken;
    else if (!taken.length) {
      ack = [];
      if (!r.more && clean) break;
    }
  }
  if (state.drop) {
    await call(state.drop, "DELETE", "?bells=1").catch((e) => { if (!(e instanceof Missing)) throw e; });
    state = { ...state, drop: undefined };
    await setLocal("sync", state);
    await silentBell();
  }
  state = await shareRing(auth, state);
  await shareTimes(auth, state, bells);
}

/** Сообщить серверу ссылку кольца и открытый ключ. Закрытый остаётся у устройств. */
async function shareRing(auth: string, state: SyncState): Promise<SyncState> {
  const r = getSnapshot().ring;
  const now = r ? `${r.link} ${r.pub} ${r.notify}` : undefined;
  if (now === state.ring) return state;
  await call(auth, "POST", "/ring", r ? { link: r.link, key: r.pub, notify: r.notify } : { link: null });
  const next = { ...state, ring: now };
  await setLocal("sync", next);
  return next;
}

/** Моменты, когда будить, — общие: дело могли добавить на ноутбуке, а напомнить должен закрытый телефон */
async function shareTimes(auth: string, state: SyncState, bells: number) {
  const b = await getLocal<BellLocal>("bell");
  const link = b && state.linked !== b.token ? b.token : undefined;
  if (!bells && !link) return;
  const s = getSnapshot();
  const list = wakeTimes({ tasks: s.tasks, marks: s.marks, snoozes: s.snoozes, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, morning: s.morning ?? b?.morning ?? 540 }, Date.now());
  const times = list.join();
  if (!link && times === state.times) return;
  const { linked } = (await (await call(auth, "POST", "/times", { times: list, link })).json()) as { linked?: boolean };
  await setLocal("sync", { ...state, times, ...(link && linked && { linked: link }) });
}

let active: Promise<void> | null = null;
let again = false;
/** Синхронизировать сейчас. Ошибки не бросает: они видны в настройках, а попытка повторится. */
export function syncNow(): Promise<void> {
  if (active) {
    again = true;
    return active;
  }
  active = (async () => {
    do {
      again = false;
      try {
        await alone(pass);
        const st = await getLocal<SyncState>("sync");
        if (st?.on) setSync({ on: true, state: "ok", at: st.at, error: "" });
      } catch (e) {
        if (e instanceof Missing) return;
        console.error(e);
        setSync({ on: true, state: e instanceof Offline ? "offline" : "error", at: getSnapshot().sync?.at ?? 0, error: e instanceof Error ? e.message : String(e) });
        return;
      }
    } while (again);
  })().finally(() => (active = null));
  return active;
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function soon(ms = 400) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}

// ---------- Действия в настройках: ошибку показывает вызывающий ----------

const on = () => {
  setSync({ on: true, state: "ok", at: Date.now(), error: "" });
  // Галочку рано: первый обмен только начинается
  moving(0);
};

export async function enableSync() {
  await alone(async () => {
    await ensureCode();
    const old = await getLocal<SyncState>("sync");
    // Первый раз берём заготовленный код: им могли зашифровать резервную копию. Если синхронизация здесь уже была, код нужен новый.
    const next = old ? newCode() : undefined;
    const r = await exchange(next ? await authToken(next) : await currentAuth(), { since: 0, push: [], create: true });
    // Прежняя синхронизация могла остаться на других устройствах (made), кольцо — у неё; иначе забрали бы ссылку себе
    if (next) await switchCode(next, fresh(r.made), old!.made || old!.note ? [RING_ID] : []);
    else await forgetServer(fresh(r.made));
    on();
    await pass();
  });
  void live();
}

/** Подключиться к коду с другого устройства. Дела, которые уже есть здесь, добавятся к общим. */
export async function joinSync(typed: string) {
  const code = readCode(typed);
  if (!code) throw new Error(t.sync.errCode);
  await alone(async () => {
    await ensureCode();
    const r = await exchange(await authToken(code), { since: 0, push: [] }).catch((e) => {
      throw e instanceof Missing ? new Error(t.sync.errNothing) : e;
    });
    const old = await getLocal<SyncState>("sync");
    // Вернулись к своему же коду: продолжаем с прежнего места, иначе удалённое за это время воскреснет
    if (readCode(accessCode()) === code) await (old?.made === r.made ? setLocal("sync", { ...old, on: true, note: undefined }) : forgetServer(fresh(r.made)));
    else await switchCode(code, fresh(r.made), [SETTINGS_ID, RING_ID]);
    on();
    await pass();
  });
  void live();
}

/** Новый код: всё перешифровать, отправить в новое хранилище, прежнее удалить */
export async function changeCode() {
  await alone(async () => {
    await pass(); // сначала забираем всё, что успели другие устройства
    const next = newCode();
    const r = await exchange(await authToken(next), { since: 0, push: [], create: true });
    await switchCode(next, { ...fresh(r.made), drop: await currentAuth() });
    await renewKeys();
    on();
    await pass();
  });
  void live();
}

/** Отключить это устройство: копия на сервере и другие устройства остаются */
export async function leaveSync() {
  await alone(async () => {
    const st = await getLocal<SyncState>("sync");
    const b = await getLocal<BellLocal>("bell");
    if (b) await call(await currentAuth(), "POST", "/times", { unlink: b.token }).catch(() => {});
    if (st) await setLocal("sync", { ...st, on: false, linked: undefined });
  });
  setSync(null);
  void live();
  await silentBell();
}

export async function removeCopy() {
  await alone(async () => {
    await call(await currentAuth(), "DELETE").catch((e) => { if (!(e instanceof Missing)) throw e; });
    await stop();
  });
  setSync(null);
  void live();
}

// ---------- Открытая страница: узнавать об изменениях сразу ----------

let socket: WebSocket | null = null;
let retry = 2000;
let beat: ReturnType<typeof setInterval> | undefined;

function hangUp() {
  clearInterval(beat);
  const old = socket;
  socket = null;
  old?.close();
}

async function live() {
  hangUp();
  if (document.hidden || !getSnapshot().sync?.on) return;
  const auth = await currentAuth();
  if (socket) return;
  const ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/sync/live`, ["memoreto", auth]);
  socket = ws;
  let heard = Date.now();
  ws.onopen = () => {
    retry = 2000;
    soon(0);
    beat = setInterval(() => {
      // Телефон сменил сеть — соединение может молча умереть
      if (Date.now() - heard > 70_000) return void live();
      ws.send("ping");
    }, 30_000);
  };
  ws.onmessage = (e) => {
    heard = Date.now();
    if (e.data !== "pong") soon(50);
  };
  ws.onclose = () => {
    if (socket !== ws) return;
    hangUp();
    setTimeout(() => { if (!socket) void live(); }, retry);
    retry = Math.min(retry * 2, 60_000);
  };
}

export async function watchSync() {
  const st = await getLocal<SyncState>("sync");
  setSync(st ? { on: st.on, state: "ok", at: st.at, error: st.note ?? "" } : null);
  onWrite(() => { if (getSnapshot().sync?.on) soon(); });
  // Другая вкладка сменила или стёрла код — слушаем уже его
  let code = accessCode();
  subscribe(() => {
    if (accessCode() === code) return;
    code = accessCode();
    void getLocal<SyncState>("sync").then((x) => { setSync(x ? { on: x.on, state: "ok", at: x.at, error: x.note ?? "" } : null); void live(); });
  });
  addEventListener("online", () => { if (getSnapshot().sync?.on) { soon(0); void live(); } });
  document.addEventListener("visibilitychange", () => {
    if (!getSnapshot().sync?.on) return;
    // Уходя со страницы, отправляем последнее
    void syncNow();
    void live();
  });
  setInterval(() => { if (!document.hidden && getSnapshot().sync?.on && getSnapshot().sync?.state !== "ok") soon(0); }, 30_000);
  if (st?.on) {
    soon(0);
    void live();
  }
}
