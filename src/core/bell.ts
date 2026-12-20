/** Уведомления на этом устройстве: включить, выключить, передать серверу моменты, показать по сигналу. */
import { lang, t } from "./lang";
import { localDay } from "./schedule";
import { getLocal, getSnapshot, onErase, saveShared, setBell, setLocal, start, subscribe, TZ } from "./store";
import { onBellReset, syncNow } from "./sync";
import { due, MORNING, wakeTimes, type Alert, type Plan } from "./wake";

/** Хранится только в этом браузере. token — секрет устройства на сервере, с кодом доступа не связан */
export interface Local { token: string; morning: number; last: number; sent: string; sentAt: number; ringLast?: number; ringTest?: number }
export type Support = "ok" | "home" | "none" | "denied";

const plan = (morning: number): Plan => {
  const s = getSnapshot();
  return { tasks: s.tasks, marks: s.marks, snoozes: s.snoozes, tz: TZ, morning: s.morning ?? morning };
};

export function support(): Support {
  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (apple && !matchMedia("(display-mode: standalone)").matches) return "home";
  if (!("serviceWorker" in navigator && "PushManager" in window && "Notification" in window)) return "none";
  return Notification.permission === "denied" ? "denied" : "ok";
}

const call = (method: string, token: string, body?: object) =>
  fetch("/api/bell", { method, keepalive: true, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: body && JSON.stringify(body) });

const limited = <T>(p: Promise<T>, what: string) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(what)), 10_000))]);
const worker = () => limited(navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready), t.bell.errWorker);

async function subscription(reg: ServiceWorkerRegistration): Promise<PushSubscription> {
  const old = await reg.pushManager.getSubscription();
  if (old) return old;
  const { key } = (await (await fetch("/api/bell/key")).json()) as { key: string };
  const raw = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
}

/** Передать серверу свежие моменты. Если ничего не изменилось, сутки не беспокоим его. */
export async function sync(reg: ServiceWorkerRegistration, force = false): Promise<void> {
  const b = await getLocal<Local>("bell");
  if (!b) return;
  const now = Date.now();
  const times = wakeTimes(plan(b.morning), now);
  const sub = await subscription(reg);
  const sent = `${sub.endpoint} ${times.join()}`;
  if (!force && b.sent === sent && now - b.sentAt < 86_400_000) return;
  const res = await call("PUT", b.token, { endpoint: sub.endpoint, times });
  if (!res.ok) throw new Error(t.sync.errServer(res.status));
  const fresh = await getLocal<Local>("bell");
  if (fresh?.token === b.token) await setLocal("bell", { ...fresh, sent, sentAt: now });
}

/** Браузер не дал разрешения. Почему, он не говорит: закрыли вопрос, спрятал его сам или окно приватное */
export class Refused extends Error {}

export async function enable() {
  // Разрешение спрашиваем первым: Safari требует, чтобы это случилось сразу после нажатия
  if ((await Notification.requestPermission()) !== "granted") throw new Refused();
  const reg = await worker();
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("");
  await setLocal("bell", { token, morning: MORNING, last: Date.now(), ringLast: Date.now(), sent: "", sentAt: 0 } satisfies Local);
  try {
    await sync(reg, true);
  } catch (e) {
    await setLocal("bell", undefined);
    throw e;
  }
  await syncNow(); // дальше моменты присылают и другие устройства
  setBell({ morning: MORNING, error: "" });
}

/** anyway — выключить, даже если сервер недоступен: без подписки сигналы не дойдут, и он забудет устройство сам */
export async function disable(anyway = false) {
  const b = await getLocal<Local>("bell");
  if (b) {
    const ok = await call("DELETE", b.token).then((r) => r.ok, () => false);
    if (!ok && !anyway) throw new Error(t.sync.errOffline);
  }
  await setLocal("bell", undefined);
  setBell(null);
  const reg = await navigator.serviceWorker.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
}

export async function setMorning(morning: number) {
  await saveShared({ morning });
}

/** Пробный сигнал проходит весь путь: сервер → служба доставки → устройство */
export async function probe() {
  const b = await getLocal<Local>("bell");
  if (!b) return;
  await setLocal("probe", Date.now());
  let why = "";
  // Сразу после включения служба доставки может ещё не знать нового адреса
  for (let i = 0; i < 4; i++) {
    if (i) await new Promise((r) => setTimeout(r, 4000));
    const res = await call("POST", b.token);
    if (res.ok) return;
    why = res.status === 502 ? t.bell.errPush(((await res.json()) as { status: number }).status) : t.sync.errServer(res.status);
  }
  await setLocal("probe", undefined);
  throw new Error(why);
}

let timer: ReturnType<typeof setTimeout> | undefined;
async function run() {
  clearTimeout(timer);
  timer = undefined;
  const bell = getSnapshot().bell;
  if (!bell) return;
  try {
    if (Notification.permission !== "granted") throw new Error(t.bell.errRevoked);
    await sync(await worker());
    if (getSnapshot().sync?.on) await syncNow(); // привязать уведомления к общему списку
    if (bell.error) setBell({ ...bell, error: "" });
  } catch (e) {
    setBell({ ...bell, error: e instanceof Error ? e.message : String(e) });
  }
}
function later() {
  clearTimeout(timer);
  timer = setTimeout(() => void run(), 1200);
}

/** На странице: следить за делами и обновлять моменты */
export async function watch() {
  const b = await getLocal<Local>("bell");
  setBell(b ? { morning: b.morning, error: "" } : null);
  let seen = getSnapshot();
  subscribe(() => {
    const s = getSnapshot();
    if (s.version !== seen.version && s.bell) later();
    seen = s;
  });
  onBellReset(later);
  onErase(async () => { if (getSnapshot().bell) await disable(true).catch(() => {}); });
  addEventListener("online", later);
  document.addEventListener("visibilitychange", () => (document.hidden ? timer && void run() : later()));
  later();
}

/** В фоне: пришёл сигнал. Показать уведомление обязаны всегда, иначе браузер отзовёт разрешение. */
export async function ring(reg: ServiceWorkerRegistration): Promise<void> {
  let alerts: Alert[] = [];
  let probed = false;
  let text: { title: string; body: string } | undefined;
  let locked = false;
  const now = Date.now();
  try {
    await start();
    locked = getSnapshot().status === "locked";
    if (locked) {
      // Названий без пароля не прочитать. Сказанное сейчас после разблокировки не повторяем
      const b = await getLocal<Local>("bell");
      if (b) await setLocal("bell", { ...b, last: now });
      throw new Error(t.lock.title);
    }
    if (getSnapshot().status !== "ready") throw new Error(getSnapshot().error);
    // Дело могли отметить или перенести на другом устройстве. Нет связи — показываем по своим данным.
    await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 6000))]);
    const asked = await getLocal<number>("probe");
    if (asked) await setLocal("probe", undefined);
    probed = !!asked && now - asked < 60_000;
    const b = await getLocal<Local>("bell");
    if (b) {
      alerts = due(plan(b.morning), Math.max(b.last, now - 12 * 3_600_000), now);
      const last = Math.max(now, ...alerts.map((a) => a.at));
      // Сказанное в кольцо. Отсчёт свой, по времени сервера: часы телефона могут от него отличаться
      const since = Math.max(b.ringLast ?? 0, now - 12 * 3_600_000);
      const said = getSnapshot().tasks.filter((x) => x.ring && x.ring > since).sort((x, y) => x.ring! - y.ring!);
      if (getSnapshot().ring?.notify) alerts.push(...said.map((x) => ({ at: x.ring!, tag: `ring ${x.id}`, title: `💍 ${x.title}`, body: t.alert.ring })));
      const tested = getSnapshot().ringTested;
      if (tested > (b.ringTest ?? now - 600_000)) alerts.push({ at: tested, tag: `test ${tested}`, title: t.alert.ringOk, body: t.alert.ringOkText });
      await setLocal("bell", { ...b, last, ringLast: Math.max(since, ...said.map((x) => x.ring!)), ringTest: Math.max(b.ringTest ?? 0, tested) });
      if (!alerts.length && !getSnapshot().ring) text = { title: "Memoreto", body: t.alert.allDone };
    }
    if (probed) text = { title: t.alert.works, body: t.alert.worksText };
  } catch (e) {
    if (!locked) console.error(e);
  }
  const look = { icon: "/icon-180.png", lang };
  // Язык известен только после чтения хранилища
  text ??= { title: "Memoreto", body: t.alert.look };
  if (probed || !alerts.length) await reg.showNotification(text.title, { body: text.body, tag: "memoreto", data: "/", ...look, ...(locked && { renotify: true }) });
  const today = localDay(now, TZ);
  for (const a of alerts) {
    const tag = a.tag === "morning" ? `morning ${today}` : a.tag;
    // Прежнее об этом же деле убираем, а новое должно прозвучать: без renotify замена проходит молча
    for (const old of await reg.getNotifications({ tag }).catch(() => [])) old.close();
    await reg.showNotification(a.title, {
      body: a.body, tag, ...{ renotify: true },
      data: a.open ? `/#open/${a.open.task}/${encodeURIComponent(a.open.slot)}` : a.tag.startsWith("ring ") ? "/#backlog" : a.tag.startsWith("test ") ? "/#settings" : "/#day", ...look,
    });
  }
  // Дел мы не прочитали: пустой список стёр бы на сервере все моменты
  if (getSnapshot().status === "ready") await sync(reg).catch((e) => console.error(e));
}

/** При блокировке: убрать с экрана уведомления с названиями дел */
export async function clearShown() {
  const reg = await navigator.serviceWorker?.getRegistration();
  for (const n of (await reg?.getNotifications()) ?? []) n.close();
}
