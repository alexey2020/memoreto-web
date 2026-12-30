import { useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { nowParts, TZ } from "./core/actions";
import { needsStep } from "./core/goals";
import { watch } from "./core/bell";
import { watchShop } from "./core/shopnote";
import { watchSync } from "./core/sync";
import { t } from "./core/lang";
import { checkLock, getSnapshot, keepStorage, start, subscribe, watchLock } from "./core/store";
import { finishLeft } from "./closing";
import { Backlog } from "./Backlog";
import { Day } from "./Day";
import { Goals } from "./Goals";
import { Locked } from "./Lock";
import { Notes } from "./Notes";
import { Place } from "./Place";
import { Settings } from "./Settings";
import { Stopped } from "./SyncStart";
import { SyncIcon } from "./SyncIcon";
import { watchUpdates } from "./update";
import "./styles.css";

const TABS = ["day", "goals", "backlog", "notes", "settings"] as const;
type Tab = (typeof TABS)[number];
/** Адрес из уведомления: #open/<дело>/<срабатывание> */
const target = () => { const m = /^#open\/([0-9a-f]+)\/(.+)$/.exec(location.hash); return m && { task: m[1], slot: decodeURIComponent(m[2]) }; };
/** Перенос из бота: раздел в настройках, пока виден только по этому адресу */
const IMPORT = "#import";
const tabFromUrl = (): Tab => location.hash === IMPORT ? "settings" : TABS.find((x) => `#${x}` === location.hash) ?? "day";

/** Проверка кольца пришла, пока страница открыта. Где включены уведомления, об этом скажет уведомление. */
function RingToast({ tested, quiet }: { tested: number; quiet: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    // При открытии страницы приходит и время давней проверки: о ней молчим
    if (quiet || Math.abs(Date.now() - tested) > 60_000) return;
    setShown(true);
    const timer = setTimeout(() => setShown(false), 8000);
    return () => clearTimeout(timer);
  }, [tested]);
  return <div className="toast" role="status">{shown && <p><b>{t.alert.ringOk}</b><br />{t.alert.ringOkText}</p>}</div>;
}

function App() {
  const s = useSyncExternalStore(subscribe, getSnapshot);
  const [tab, setTab] = useState<Tab>(tabFromUrl);
  const [go, setGo] = useState(() => ({ n: 0, to: target() }));
  const [now, setNow] = useState(nowParts);
  useEffect(() => {
    const tick = () => setNow((old) => { const n = nowParts(); return n.day === old.day && n.min === old.min ? old : n; });
    const onHash = () => { setTab(tabFromUrl()); const to = target(); setGo((g) => ({ n: to ? g.n + 1 : g.n, to })); };
    const timer = setInterval(tick, 10_000);
    addEventListener("hashchange", onHash);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(timer); removeEventListener("hashchange", onHash); document.removeEventListener("visibilitychange", tick); };
  }, []);
  useEffect(() => setNow(nowParts()), [s.zone]);
  if (s.status === "loading") return null;
  if (s.status === "locked") return <Locked />;
  if (s.status === "insecure") return (
    <main className="failed">
      <h1>{t.start.insecure}</h1>
      <p>{t.start.insecureText}</p>
      <a className="btn main" href={`https://${location.host}/`}>{t.start.https}</a>
    </main>
  );
  if (s.status === "failed") return (
    <main className="failed">
      <h1>{t.start.failed}</h1>
      <p>{t.start.failedText}</p>
      <button className="btn main" onClick={() => location.reload()}>{t.start.again}</button>
      <p className="hint" role="alert">{t.start.why(s.error)}</p>
    </main>
  );
  return (
    <>
      <main>
        <Place s={s} screen={tab === "settings" ? undefined : tab} />
        {s.sync?.lost && <Stopped />}
        {s.error && <p className="error" role="alert">{s.error}</p>}
        {tab === "day" && <Day key={go.n} s={s} now={now} go={go.to} onGone={() => { setGo((g) => ({ ...g, to: null })); history.replaceState(null, "", "#day"); }} />}
        {tab === "goals" && <Goals s={s} now={now} />}
        {tab === "backlog" && <Backlog s={s} now={now} />}
        {tab === "notes" && <Notes s={s} />}
        {tab === "settings" && <Settings s={s} fromBot={location.hash === IMPORT} />}
      </main>
      <RingToast tested={s.ringTested} quiet={!!s.bell} />
      <nav className="tabs" aria-label={t.tabs.label}>
        {TABS.map((x) => (
          <a key={x} href={`#${x}`} aria-current={x === tab ? "page" : undefined} className={x === "settings" ? "gear" : undefined}>{x === "settings" ? <><Gear /><SyncIcon s={s} /></> : t.tabs[x]}{x === "goals" && needsStep(s.goals, s.tasks, s.marks, now.day, TZ) && <i className="need" role="img" aria-label={t.goals.need} />}</a>
        ))}
      </nav>
    </>
  );
}

/** «Настройки» в нижнем меню — шестерёнкой: так остальным разделам достаётся больше места */
function Gear() {
  return (
    <svg className="cog" viewBox="0 0 24 24" role="img" aria-label={t.tabs.settings}>
      <path d="M19.13 10.03L21.86 10.31L21.86 13.69L19.13 13.97L18.44 15.65L20.17 17.77L17.77 20.17L15.65 18.44L13.97 19.13L13.69 21.86L10.31 21.86L10.03 19.13L8.35 18.44L6.23 20.17L3.83 17.77L5.56 15.65L4.87 13.97L2.14 13.69L2.14 10.31L4.87 10.03L5.56 8.35L3.83 6.23L6.23 3.83L8.35 5.56L10.03 4.87L10.31 2.14L13.69 2.14L13.97 4.87L15.65 5.56L17.77 3.83L20.17 6.23L18.44 8.35Z" />
      <circle cx="12" cy="12" r="3.2" />
    </svg>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
watchLock(() => location.reload());
// Спавшая вкладка могла пропустить сообщение о блокировке
document.addEventListener("visibilitychange", () => { if (!document.hidden) void checkLock(); });
addEventListener("pageshow", (e) => { if ((e as PageTransitionEvent).persisted) void checkLock(); });
void start().then(() => { void checkLock(); if (getSnapshot().status !== "ready") return;
  finishLeft();
  keepStorage();
  return watch().then(watchSync).then(watchShop);
});
if ("serviceWorker" in navigator && !import.meta.env.DEV) {
  watchUpdates();
  // Нажали на уведомление, когда страница уже открыта
  navigator.serviceWorker.addEventListener("message", (e) => {
    const { go } = (e.data ?? {}) as { go?: string };
    if (go === undefined) return;
    history.replaceState(null, "", "#day");
    if (go.startsWith("#") && go !== "#day") location.hash = go;
    else dispatchEvent(new Event("hashchange"));
  });
}
