import { useState } from "react";
import { disable, enable, probe, setMorning, support } from "./core/bell";
import { t } from "./core/lang";
import { fmtMinutes, parseTime } from "./core/schedule";
import type { Snapshot } from "./core/store";

export function BellSection({ s }: { s: Snapshot }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const can = support();
  const act = (fn: () => Promise<unknown>, ok: string, bad: string, wait = "") => async () => {
    setBusy(true);
    setMsg(wait);
    try {
      await fn();
      setMsg(ok);
    } catch (e) {
      setMsg(`${bad}: ${e instanceof Error ? e.message : e}.`);
    }
    setBusy(false);
  };
  return (
    <section>
      <h2>{t.bell.title}</h2>
      {s.bell ? (
        <>
          <p className="hint">{t.bell.on}</p>
          <label className="setting">{t.bell.morning}
            <input type="time" key={s.morning ?? s.bell.morning} defaultValue={fmtMinutes(s.morning ?? s.bell.morning)} onBlur={(e) => {
              const m = parseTime(e.target.value);
              if (m !== null && m !== (s.morning ?? s.bell!.morning)) void setMorning(m);
            }} />
          </label>
          {s.bell.error && <p className="error" role="alert">{t.bell.stale(s.bell.error)}</p>}
          <div className="chips">
            <button className="btn" disabled={busy} onClick={act(probe, /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints < 2 ? t.bell.probeMac : t.bell.probeOther, t.bell.failed, t.bell.probing)}>{t.bell.probe}</button>
            <button className="btn" disabled={busy} onClick={act(() => disable(), t.bell.isOff, t.bell.notOff)}>{t.bell.turnOff}</button>
          </div>
        </>
      ) : can === "home" ? (
        <>
          <p>{t.bell.home}</p>
          <ol>
            {t.bell.homeSteps.map((x) => <li key={x}>{x}</li>)}
          </ol>
          <p className="hint">{t.bell.homeHint}</p>
        </>
      ) : can === "none" ? <p className="hint">{t.bell.none}</p>
        : can === "denied" ? <p className="hint">{t.bell.denied}</p>
        : (
          <>
            <p className="hint">{t.bell.about}</p>
            <button className="btn main" disabled={busy} onClick={act(enable, t.bell.isOn, t.bell.notOn, t.bell.turningOn)}>{t.bell.turnOn}</button>
          </>
        )}
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
