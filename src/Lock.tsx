import { useEffect, useState } from "react";
import { clearShown, disable } from "./core/bell";
import { t } from "./core/lang";
import { eraseAll, lock, lockedHint, setNotice, unlock } from "./core/store";

/** Замок в верхней строке: виден, когда задан пароль. Страница открывается заново, чтобы в памяти ничего не осталось */
export function LockButton() {
  const go = async () => {
    try {
      await lock();
    } catch (e) {
      return setNotice({ text: t.common.failed(e instanceof Error ? e.message : String(e)) });
    }
    await clearShown().catch(() => {});
    location.reload();
  };
  return (
    <button className="help lock" aria-label={t.lock.lock} title={t.lock.lock} onClick={() => void go()}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></svg>
    </button>
  );
}

/** Вместо всех экранов, пока не введут пароль. Ни названий, ни кода здесь нет */
export function Locked() {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [ask, setAsk] = useState(false);
  const [hint, setHint] = useState("");
  useEffect(() => { void lockedHint().then(setHint, () => {}); }, []);
  const run = async (fn: () => Promise<boolean>) => {
    setBusy(true);
    setWhy("");
    try {
      if (await fn()) return location.reload();
      setWhy(t.lock.wrong);
    } catch (e) {
      setWhy(t.common.failed(e instanceof Error ? e.message : String(e)));
    }
    setBusy(false);
  };
  const erase = async () => {
    // Иначе сервер продолжал бы будить устройство, на котором ничего нет
    await disable(true).catch(() => {});
    await eraseAll();
    return true;
  };
  return (
    <main className="failed">
      <h1>{t.lock.title}</h1>
      <form className="restore" onSubmit={(e) => { e.preventDefault(); void run(() => unlock(pw)); }}>
        <input type="password" name="password" autoComplete="current-password" autoFocus aria-label={t.sync.password} placeholder={t.sync.password} value={pw} onChange={(e) => { setPw(e.target.value); setWhy(""); }} />
        {why && <p className="error" role="alert">{why}</p>}
        <button className="btn main" disabled={busy || !pw}>{t.lock.unlock}</button>
      </form>
      <details>
        <summary>{t.lock.forgot}</summary>
        {hint && !ask && <p><b>{t.lock.hint(hint)}</b></p>}
        <p>{ask ? t.lock.eraseText : t.lock.forgotText}</p>
        {ask ? (
          <div className="chips">
            <button className="btn danger" disabled={busy} onClick={() => void run(erase)}>{t.sync.eraseYes}</button>
            <button className="btn" disabled={busy} onClick={() => setAsk(false)}>{t.common.cancel}</button>
          </div>
        ) : <button className="btn danger" onClick={() => setAsk(true)}>{t.sync.erase}</button>}
      </details>
    </main>
  );
}
