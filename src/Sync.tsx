import { useState } from "react";
import { clock } from "./core/actions";
import { CodeInput } from "./CodeInput";
import { t } from "./core/lang";
import { accessCode, type Snapshot } from "./core/store";
import { tasksCats } from "./core/words";
import { changeCode, enableSync, joinSync, leaveSync, removeCopy, syncNow } from "./core/sync";

type Ask = "change" | "leave" | "remove";
const asks = (): Record<Ask, { text: string; yes: string; run: () => Promise<void>; ok: string }> => ({
  change: { text: t.sync.changeText, yes: t.sync.change, run: changeCode, ok: t.sync.changed },
  leave: { text: t.sync.leaveText, yes: t.sync.leaveYes, run: leaveSync, ok: t.sync.left },
  remove: { text: t.sync.removeText, yes: t.sync.removeYes, run: removeCopy, ok: t.sync.removed },
});

export function SyncSection({ s }: { s: Snapshot }) {
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [join, setJoin] = useState(false);
  const [first, setFirst] = useState(false);
  const [ask, setAsk] = useState<Ask | null>(null);
  const on = !!s.sync?.on;
  const ASK = asks();

  const act = async (fn: () => Promise<void>, ok: string, wait: string) => {
    setBusy(true);
    setMsg(wait);
    try {
      await fn();
      setMsg(ok);
      setJoin(false);
      setFirst(false);
      setAsk(null);
    } catch (e) {
      setMsg(t.common.failed(e instanceof Error ? e.message : String(e)));
    }
    setBusy(false);
  };

  return (
    <section>
      <h2>{t.sync.title}</h2>
      {on ? (
        <>
          <p role="status" className={!s.moving && s.sync!.state === "error" ? "error" : undefined}>
            {s.moving ? (s.moving.left ? t.sync.sending(s.moving.left) : t.sync.moving)
              : s.sync!.state === "ok" ? t.sync.ok(clock(s.sync!.at || Date.now()))
              : s.sync!.state === "offline" ? t.sync.offline
              : t.sync.error(s.sync!.error)}
          </p>
          {!s.moving && s.sync!.state !== "ok" && <button className="btn" onClick={() => void syncNow()}>{t.sync.again}</button>}
          <p>{t.sync.here(tasksCats(s.tasks.length, s.cats.length, s.shop.length).join(", "))}</p>
          <p className="hint">{t.sync.others}</p>
          <CodeBox shown={shown} setShown={setShown} hint={t.sync.codeHint} />
          {msg && <p role="status">{msg}</p>}
          <details>
            <summary>{t.common.more}</summary>
            {ask ? (
              <>
                <p data-busy>{ASK[ask].text}{ask === "remove" && s.ring && t.sync.removeRing}</p>
                <div className="chips">
                  <button className="btn main" disabled={busy} onClick={() => void act(ASK[ask].run, ASK[ask].ok, t.common.wait).then(() => ask === "change" && setShown(true))}>{ASK[ask].yes}</button>
                  <button className="btn" disabled={busy} onClick={() => setAsk(null)}>{t.common.cancel}</button>
                </div>
              </>
            ) : (
              <>
                <p>{t.sync.lost}</p>
                <button className="btn" onClick={() => { setAsk("change"); setMsg(""); }}>{t.sync.change}</button>
                <div className="chips">
                  <button className="btn" onClick={() => { setAsk("leave"); setMsg(""); }}>{t.sync.leave}</button>
                  <button className="btn" onClick={() => { setAsk("remove"); setMsg(""); }}>{t.sync.remove}</button>
                </div>
              </>
            )}
          </details>
        </>
      ) : join ? (
        <Join busy={busy} onCode={(code) => void act(async () => { await joinSync(code); setShown(false); }, t.sync.joined, t.sync.joining)} onClose={() => { setJoin(false); setMsg(""); }} />
      ) : (
        <>
          {s.sync?.error && <p className="error" role="alert">{s.sync.error}</p>}
          <p className="hint">{t.sync.about}</p>
          {first ? (
            <>
              <p data-busy><b>{t.sync.first}</b></p>
              <p>{t.sync.firstText}</p>
              <div className="chips">
                <button className="btn main" disabled={busy} onClick={() => void act(enableSync, t.sync.created, t.sync.creating).then(() => setShown(true))}>{t.sync.createNew}</button>
                <button className="btn" disabled={busy} onClick={() => { setFirst(false); setJoin(true); setMsg(""); }}>{t.sync.haveCode}</button>
                <button className="btn" disabled={busy} onClick={() => { setFirst(false); setMsg(""); }}>{t.common.cancel}</button>
              </div>
            </>
          ) : (
            <div className="chips">
              <button className="btn main" onClick={() => { setFirst(true); setMsg(""); }}>{t.sync.create}</button>
              <button className="btn" onClick={() => { setJoin(true); setMsg(""); }}>{t.sync.enter}</button>
            </div>
          )}
        </>
      )}
      {!on && msg && <p role="status">{msg}</p>}
    </section>
  );
}

/** Код показываем только по нажатию: экран могут увидеть посторонние */
export function CodeBox({ shown, setShown, hint }: { shown: boolean; setShown: (x: boolean) => void; hint: string }) {
  return (
    <>
      {shown && (
        <>
          <p className="code">{accessCode()}</p>
          <p className="hint">{hint}</p>
        </>
      )}
      <div className="chips">
        <button className="btn" onClick={() => setShown(!shown)}>{shown ? t.sync.hide : t.sync.show}</button>
        {shown && <Copy text={accessCode()} label={t.sync.copyCode} />}
      </div>
    </>
  );
}

export function Copy({ text, label = t.common.copy }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <button className="btn" onClick={() => void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); })}>{done ? t.common.copied : label}</button>;
}

export function Join({ busy, onCode, onClose }: { busy: boolean; onCode: (code: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  return (
    <form className="restore" onSubmit={(e) => { e.preventDefault(); onCode(typed); }}>
      <p className="hint">{t.sync.joinHint}</p>
      <CodeInput value={typed} onChange={setTyped} label={t.sync.joinLabel} />
      <div className="chips"><button className="btn main" disabled={busy || !typed.trim()}>{t.sync.join}</button><button type="button" className="btn" disabled={busy} onClick={onClose}>{t.common.cancel}</button></div>
    </form>
  );
}
