import { useState } from "react";
import { ClockInput } from "./ClockInput";
import { disable, enable, probe, Refused, setMorning, support } from "./core/bell";
import { t } from "./core/lang";
import { fmtMinutes, parseTime } from "./core/schedule";
import { accessCode, type Snapshot } from "./core/store";
import { createCode } from "./core/sync";
import { Copy } from "./Sync";
import { useDraft } from "./useDraft";

function Morning({ value }: { value: string }) {
  // Без времени утреннего уведомления не бывает: пустое поле возвращает прежнее
  const [v, setV, flush] = useDraft(value, (x) => { const m = parseTime(x); if (m === null) setV(value); else void setMorning(m); });
  return <ClockInput value={v} onChange={setV} onBlur={flush} />;
}

export function BellSection({ s }: { s: Snapshot }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [refused, setRefused] = useState(false);
  const can = support();
  const act = (fn: () => Promise<unknown>, ok: string, bad: string, wait = "") => async () => {
    setBusy(true);
    setRefused(false);
    setMsg(wait);
    try {
      await fn();
      setMsg(ok);
    } catch (e) {
      if (e instanceof Refused) (setMsg(""), setRefused(true));
      else setMsg(`${bad}: ${e instanceof Error ? e.message : e}.`);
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
            <Morning key={s.morning ?? s.bell.morning} value={fmtMinutes(s.morning ?? s.bell.morning)} />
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
            <li>{s.sync?.on ? t.bell.homeCode : t.bell.homeSync}
              <div className="chips">
                {s.sync?.on ? <Copy text={accessCode()} label={t.sync.copyCode} />
                  : <button className="btn" disabled={busy} onClick={act(createCode, "", t.bell.failed, t.sync.creating)}>{t.bell.homeSyncYes}</button>}
              </div>
            </li>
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
      {refused && can === "ok" && (
        <div className="refused" role="status">
          <p><b>{t.bell.refused}</b></p>
          <ul className="why">{t.bell.refusedWhy.map(([ask, what]) => <li key={ask}><b>{ask}</b> {what}</li>)}</ul>
        </div>
      )}
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
