import { useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { nowParts } from "./core/actions";
import { watch } from "./core/bell";
import { watchSync } from "./core/sync";
import { t } from "./core/lang";
import { watchUsage } from "./core/usage";
import { getSnapshot, start, subscribe } from "./core/store";
import { Backlog } from "./Backlog";
import { Day } from "./Day";
import { Settings } from "./Settings";
import { Shop } from "./Shop";
import { SyncIcon } from "./SyncIcon";
import { watchUpdates } from "./update";
import "./styles.css";

const TABS = ["day", "backlog", "shop", "settings"] as const;
type Tab = (typeof TABS)[number];
/** Адрес из уведомления: #open/<дело>/<срабатывание> */
const target = () => { const m = /^#open\/([0-9a-f]+)\/(.+)$/.exec(location.hash); return m && { task: m[1], slot: decodeURIComponent(m[2]) }; };
/** Перенос из бота: раздел в настройках, пока виден только по этому адресу */
const IMPORT = "#import";
/** Из приветствия — сразу к нейрофункциям */
const NEURO = "#neuro";
const tabFromUrl = (): Tab => location.hash === IMPORT || location.hash === NEURO ? "settings" : TABS.find((x) => `#${x}` === location.hash) ?? "day";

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
  if (s.status === "loading") return null;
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
        {s.error && <p className="error" role="alert">{s.error}</p>}
        {tab === "day" && <Day key={go.n} s={s} now={now} go={go.to} onGone={() => { setGo((g) => ({ ...g, to: null })); history.replaceState(null, "", "#day"); }} />}
        {tab === "backlog" && <Backlog s={s} now={now} />}
        {tab === "shop" && <Shop s={s} />}
        {tab === "settings" && <Settings s={s} fromBot={location.hash === IMPORT} toNeuro={location.hash === NEURO} />}
      </main>
      <RingToast tested={s.ringTested} quiet={!!s.bell} />
      <nav className="tabs" aria-label={t.tabs.label}>
        {TABS.map((x) => (
          <a key={x} href={`#${x}`} aria-current={x === tab ? "page" : undefined}>{x === "settings" && <SyncIcon s={s} />}{t.tabs[x]}</a>
        ))}
      </nav>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
void start().then(() => { if (getSnapshot().status !== "ready") return;
  watchUsage();
  return watch().then(watchSync);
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
