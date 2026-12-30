/**
 * Обмен с сервером: отправить своё, забрать чужое, повторять, пока обе стороны не сойдутся.
 * На сервер уходит только шифротекст; правки объединяет устройство (merge.ts).
 */
import { t } from "./lang";
import { authToken, codeOf, dataKey, fromBase64, hintSecret, newCode, open, readCode, seal, toBase64, withPassword } from "./crypto";
import { accessCode, askToSaveCode, currentAuth, currentSecret, ensureCode, forgetServer, getLocal, getSnapshot, hasPassword, lockedNow, onWrite, passwordHint, receive, setLocal, setMoving, setPasswordHint, setSync, setTested, subscribe, switchCode, type Incoming, type SyncState, TZ, unsent, unsentCount, write } from "./store";
import { renewKeys, takeMail, type Mail } from "./ring";
import { RING_CAT, RING_ID, SETTINGS_ID, type Data, type Shared } from "./types";
import { wakeTimes } from "./wake";
import { carryOld } from "./carry";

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

/** Состояние синхронизации для экрана */
const shown = (st?: SyncState) => (st ? { on: st.on, state: "ok" as const, at: st.at, error: st.note ?? "", lost: !st.on && !!st.note && !st.calm } : null);

async function stop(note = "") {
  const st: SyncState = { on: false, seq: 0, at: 0, times: "", made: 0, note };
  await forgetServer(st);
  await setLocal(BROUGHT, undefined);
  setSync(shown(st));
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

/**
 * Категории, с которыми это устройство пришло по коду. Есть у других такая же по названию — дела переходят в неё, своя исчезает.
 * Список лежит в хранилище до конца первого полного обмена: связь могла оборваться посередине.
 */
const BROUGHT = "brought";
async function joinCats(brought: string[]): Promise<boolean> {
  const { cats, tasks } = getSnapshot();
  const changes: [string, Data][] = [];
  for (const id of brought) {
    const mine = cats.find((c) => c.id === id);
    const theirs = cats.find((c) => c.name === mine?.name && !brought.includes(c.id));
    if (!theirs) continue;
    for (const { id: n, ...task } of tasks) if (task.cat === id) changes.push([n, { ...task, cat: theirs.id }]);
    changes.push([id, { k: "gone" }]);
  }
  if (changes.length) await write(changes);
  return changes.length > 0;
}

/** Полный обмен. Вызывать только внутри alone. */
const pass = () => run().finally(settled);

async function run(): Promise<void> {
  await ensureCode();
  // Без ключа обмениваться нечем, а с чужим пропуском сервер ответил бы, что хранилища нет
  if (await lockedNow()) return;
  let state = await getLocal<SyncState>("sync");
  if (!state?.on) return;
  const auth = await currentAuth();
  let bells = 0;
  let ack: string[] = [];
  let brought = await getLocal<string[]>(BROUGHT);
  for (let n = 0; ; n++) {
    // Каждый круг что-то продвигает; столько кругов значит, что устройство и сервер не сойдутся
    if (n > 400) throw new Error(t.sync.errLoop);
    const push = await unsent(BATCH);
    // Связи не было — не мигаем при каждой попытке: покажем, когда сервер ответит
    const quiet = n === 0 && getSnapshot().sync?.state !== "ok";
    const left = push.length && (await unsentCount());
    if (left && !quiet) moving(left);
    const r: Reply = await exchange(auth, { since: state.seq, push, ack }).catch(async (e) => {
      if (e instanceof Missing) await stop(t.sync.stopped);
      throw e;
    });
    if (r.made !== state.made) {
      // Хранилище создали заново: прежние пометки «уже на сервере» неверны
      state = { ...fresh(r.made), ...(state.drop && { drop: state.drop }), ...(state.dropHint && { dropHint: state.dropHint }) };
      await forgetServer(state);
      continue;
    }
    bells = r.bells;
    if (push.length || r.more || r.changes.some((c) => c.blob)) moving(Math.max(0, left - push.length));
    state = { ...state, seq: r.seq, at: Date.now(), note: undefined };
    if (r.tested && r.tested !== state.tested) state = { ...state, tested: r.tested };
    await receive(push, r.accepted, r.changes, state);
    // Запись с таким номером там уже была: она общая, а не принесённая
    if (brought && push.some((p) => brought!.includes(p.id) && !r.accepted.includes(p.id))) {
      brought = brought.filter((id) => r.accepted.includes(id) || !push.some((p) => p.id === id));
      await setLocal(BROUGHT, brought);
    }
    if (state.tested && getSnapshot().ringTested !== state.tested) setTested(state.tested);
    // Подтверждаем записи с кольца, только когда сами дела уже на сервере: на следующем круге после отправки
    const clean = !(await unsent(1)).length;
    const waiting = (r.mail ?? []).filter((m) => !ack.includes(m.id));
    const taken = r.more ? [] : await takeMail(waiting);
    if (clean && taken.length && !(await unsent(1)).length) ack = taken;
    else if (!taken.length) {
      ack = [];
      if (r.more || !clean) continue;
      const joined = !!brought && (await joinCats(brought));
      if (brought) await setLocal(BROUGHT, (brought = undefined));
      // Всё чужое уже здесь — можно включить перенос прежним делам
      const updated = await carryOld();
      if (!joined && !updated) break;
    }
  }
  if (state.drop) {
    await call(state.drop, "DELETE", "?bells=1").catch((e) => { if (!(e instanceof Missing)) throw e; });
    state = { ...state, drop: undefined };
    await setLocal("sync", state);
    await silentBell();
  }
  if (state.dropHint) {
    await forget(state.dropHint);
    state = { ...state, dropHint: undefined };
    await setLocal("sync", state);
  }
  state = await shareRing(auth, state);
  state = await shareHint(state);
  await shareTimes(auth, state, bells);
}

/** Удалить хранилище; уже удалено — тем лучше */
const forget = (auth: string) => call(auth, "DELETE").catch((e) => { if (!(e instanceof Missing)) throw e; });

/** Подсказка для пароля — единственная запись отдельного хранилища, которое открывает один код (crypto.ts) */
const hintAuth = () => authToken(hintSecret(codeOf(currentSecret())));
async function readHint(secret: string): Promise<{ text: string; rev: number }> {
  try {
    const { changes: [x] } = await exchange(await authToken(secret), { since: 0, push: [] });
    return x?.blob ? { text: (await open<Shared>(await dataKey(secret), x.id, x.rev, fromBase64(x.blob))).hint?.text ?? "", rev: x.rev } : { text: "", rev: 0 };
  } catch (e) {
    if (e instanceof Missing) return { text: "", rev: 0 };
    throw e;
  }
}
/** Подсказка по введённому коду, без пароля. Пустая строка — её нет */
export async function hintFor(typed: string): Promise<string> {
  const code = readCode(typed);
  if (!code) throw new Error(t.sync.errCode);
  return (await readHint(hintSecret(code))).text;
}
/** Чтобы подсказку на сервере увидело новое устройство, она должна быть та же, что в настройках */
async function shareHint(state: SyncState): Promise<SyncState> {
  const text = passwordHint();
  if (text === (state.hint ?? "")) return state;
  if (!text) await forget(await hintAuth());
  else {
    const code = codeOf(currentSecret());
    const secret = hintSecret(code);
    const old = await readHint(secret);
    if (old.text !== text) {
      const rev = old.rev + 1;
      const blob = toBase64(await seal(await dataKey(secret), SETTINGS_ID, rev, { k: "set", hint: { text, code } } satisfies Shared));
      const r = await exchange(await authToken(secret), { since: 0, create: true, push: [{ id: SETTINGS_ID, base: old.rev, rev, at: Date.now(), blob }] });
      // Другое устройство успело раньше: повторим при следующем обмене
      if (!r.accepted.length) return state;
    }
  }
  const next = { ...state, hint: text || undefined };
  await setLocal("sync", next);
  return next;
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
  const list = wakeTimes({ tasks: s.tasks, marks: s.marks, snoozes: s.snoozes, tz: TZ, morning: s.morning ?? b?.morning ?? 540 }, Date.now());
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
        // Остановить её могла другая вкладка
        setSync(shown(st));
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
    // Первый раз берём заготовленный код. Если синхронизация здесь уже была, код нужен новый.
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

/** Включить синхронизацию вне её раздела. Просьбу сохранить код ставим заранее: закроют страницу посреди включения — она всё равно появится */
export async function createCode() {
  await askToSaveCode(true);
  await enableSync().catch(async (e) => { await askToSaveCode(false); throw e; });
}

/** Подключиться к коду с другого устройства. Дела, которые уже есть здесь, добавятся к общим. password — если его задавали */
export async function joinSync(typed: string, password = "") {
  const plain = readCode(typed);
  if (!plain) throw new Error(t.sync.errCode);
  const code = await withPassword(plain, password);
  await alone(async () => {
    await ensureCode();
    const r = await exchange(await authToken(code), { since: 0, push: [] }).catch((e) => {
      throw e instanceof Missing ? new Error(password ? t.sync.errNothingPassword : t.sync.errNothing) : e;
    });
    const old = await getLocal<SyncState>("sync");
    // Вернулись к своему же коду: продолжаем с прежнего места, иначе удалённое за это время воскреснет
    if (currentSecret() === code) await (old?.made === r.made ? setLocal("sync", { ...old, on: true, note: undefined }) : forgetServer(fresh(r.made)));
    else {
      const cats = getSnapshot().cats.map((c) => c.id).filter((id) => id !== RING_CAT);
      await switchCode(code, fresh(r.made), [SETTINGS_ID, RING_ID]);
      await setLocal(BROUGHT, cats.length ? cats : undefined);
    }
    on();
    await pass();
  });
  void live();
}

/**
 * Новый код: всё перешифровать, отправить в новое хранилище, прежнее удалить.
 * password — задать пароль (или новый); пустой — без пароля. plain — код, заготовленный заранее для менеджера паролей
 */
export async function changeCode(password = "", plain = newCode(), hint = "") {
  await alone(async () => {
    await pass(); // сначала забираем всё, что успели другие устройства
    const next = await withPassword(plain, password);
    const r = await exchange(await authToken(next), { since: 0, push: [], create: true });
    await switchCode(next, { ...fresh(r.made), drop: await currentAuth(), ...(hasPassword() && { dropHint: await hintAuth() }) });
    await setPasswordHint(password ? hint : "");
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

/** Синхронизация остановилась сама, и человека это устраивает: строку под шапкой убираем, объяснение в настройках остаётся */
export async function stayAlone() {
  await alone(async () => {
    const st = await getLocal<SyncState>("sync");
    if (st && !st.on) await setLocal("sync", { ...st, calm: true });
    setSync(shown(await getLocal<SyncState>("sync")));
  });
}

export async function removeCopy() {
  await alone(async () => {
    await forget(await currentAuth());
    if (hasPassword()) await forget(await hintAuth());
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
  setSync(shown(st));
  onWrite(() => { if (getSnapshot().sync?.on) soon(); });
  // Другая вкладка сменила или стёрла код — слушаем уже его
  let code = accessCode();
  subscribe(() => {
    if (accessCode() === code) return;
    code = accessCode();
    void getLocal<SyncState>("sync").then((x) => { setSync(shown(x)); void live(); });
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
  } else await carryOld();
}
