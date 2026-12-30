import { useState } from "react";
import { t } from "./core/lang";
import type { Snapshot } from "./core/store";
import { createCode, joinSync, stayAlone } from "./core/sync";
import { Join } from "./Sync";

/** Под шапкой всех экранов: на другом устройстве сменили код или пароль, и это устройство отключилось. Стоит, пока человек не решит, что делать */
export function Stopped() {
  const [busy, setBusy] = useState(false);
  const [join, setJoin] = useState(false);
  const [msg, setMsg] = useState("");
  const connect = async (code: string, password: string) => {
    setBusy(true);
    setMsg(t.sync.joining);
    try {
      await joinSync(code, password);
    } catch (e) {
      setMsg(t.common.failed(e instanceof Error ? e.message : String(e)));
    }
    setBusy(false);
  };
  return (
    <section className="stopped" aria-label={t.sync.lostTitle}>
      <p role="alert"><b>{t.sync.lostTitle}</b> {t.sync.lostText}</p>
      {join ? <Join busy={busy} hint={t.sync.lostCode} onCode={(code, password) => void connect(code, password)} onClose={() => { setJoin(false); setMsg(""); }} /> : (
        <div className="chips">
          <button className="btn main" onClick={() => setJoin(true)}>{t.sync.reconnect}</button>
          <button className="btn" onClick={() => void stayAlone()}>{t.sync.stayAlone}</button>
        </div>
      )}
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}

/** Включить синхронизацию или ввести готовый код, не уходя в настройки */
export function SyncStart({ s }: { s: Snapshot }) {
  const [busy, setBusy] = useState(false);
  const [join, setJoin] = useState(false);
  const [msg, setMsg] = useState("");
  const act = async (fn: () => Promise<void>, wait: string) => {
    setBusy(true);
    setMsg(wait);
    try {
      await fn();
      setMsg("");
    } catch (e) {
      setMsg(t.common.failed(e instanceof Error ? e.message : String(e)));
    }
    setBusy(false);
  };
  if (s.sync?.on) return <p>{t.welcome.synced}</p>;
  return (
    <>
      {join ? <Join busy={busy} onCode={(code, password) => void act(() => joinSync(code, password), t.sync.joining)} onClose={() => { setJoin(false); setMsg(""); }} /> : (
        <div className="chips">
          <button className="btn" disabled={busy} onClick={() => void act(createCode, t.sync.creating)}>{t.welcome.sync}</button>
          <button className="btn" disabled={busy} onClick={() => { setJoin(true); setMsg(""); }}>{t.sync.haveCode}</button>
        </div>
      )}
      {msg && <p role="status">{msg}</p>}
    </>
  );
}
