import { useState } from "react";
import { Choice } from "./Choice";
import { t } from "./core/lang";
import { NEURO, setNeuro } from "./core/neuro";
import { accessCode, askToSaveCode, closeWelcome, type Snapshot } from "./core/store";
import { enableSync, joinSync, leaveSync, removeCopy } from "./core/sync";
import { setStats } from "./core/usage";
import { Languages } from "./Languages";
import { Copy, Join } from "./Sync";

/** Первое знакомство: где хранить дела и два выключателя, без перечня возможностей. Вводить дела можно сразу, поле — над ним. */
export function Welcome({ s }: { s: Snapshot }) {
  return (
    <section className="welcome">
      <Languages />
      <h2>{t.welcome.title}</h2>
      <Storage s={s} />
      <h3>{t.neuro.title}</h3>
      <p>{t.welcome.neuro}</p>
      <Choice label={t.neuro.title} off={t.neuro.off} on={t.neuro.on} value={NEURO.every((f) => s.neuro.includes(f))} set={(on) => setNeuro(on)} />
      <h3>{t.stats.title}</h3>
      <p>{t.stats.what}</p>
      <Choice label={t.stats.title} off={t.stats.off} on={t.stats.on} value={s.stats} set={setStats} />
      <p>{t.welcome.later}</p>
      <div className="chips">
        <button className="btn main" onClick={() => void closeWelcome()}>{t.welcome.ok}</button>
        <a className="btn" href="#settings">{t.welcome.settings}</a>
      </div>
    </section>
  );
}

function Storage({ s }: { s: Snapshot }) {
  const [busy, setBusy] = useState(false);
  const [join, setJoin] = useState(false);
  const [msg, setMsg] = useState("");
  const on = !!s.sync?.on;
  const act = async (fn: () => Promise<void>, wait = "") => {
    setBusy(true);
    setMsg(wait);
    try {
      await fn();
      setMsg("");
      setJoin(false);
    } catch (e) {
      setMsg(t.common.failed(e instanceof Error ? e.message : String(e)));
    }
    setBusy(false);
  };
  const choose = (server: boolean) => {
    if (busy || server === on) return;
    if (server) void act(async () => {
      // Отмечаем заранее: закроют страницу посреди включения — просьба сохранить код всё равно появится
      await askToSaveCode(true);
      await enableSync().catch(async (e) => { await askToSaveCode(false); throw e; });
    }, t.sync.creating);
    // Свою только что созданную копию убираем с сервера; к чужому коду лишь подключались — там всё останется
    else void act(async () => {
      await (s.saveCode ? removeCopy() : leaveSync());
      await askToSaveCode(false);
    }, t.common.wait);
  };
  return (
    <>
      <h3>{t.welcome.where}</h3>
      <p>{t.welcome.whereText}</p>
      <Choice label={t.welcome.where} off={t.welcome.here} on={t.welcome.server} value={on} set={choose} />
      {!on && !join && <button className="link" disabled={busy} onClick={() => { setJoin(true); setMsg(""); }}>{t.sync.haveCode}</button>}
      {join && !on && <Join busy={busy} onCode={(code) => void act(() => joinSync(code), t.sync.joining)} onClose={() => { setJoin(false); setMsg(""); }} />}
      {msg && <p role="status">{msg}</p>}
      {on && s.saveCode && <Code />}
    </>
  );
}

/** Без кода копия на сервере бесполезна, поэтому просьба остаётся на экране, пока её не подтвердят */
export function SaveCode() {
  return (
    <section className="welcome">
      <h2>{t.welcome.codeTitle}</h2>
      <Code />
    </section>
  );
}

function Code() {
  return (
    <>
      <p className="code">{accessCode()}</p>
      <p>{t.welcome.code}</p>
      <div className="chips">
        <Copy text={accessCode()} label={t.sync.copyCode} />
        <button className="btn main" onClick={() => void askToSaveCode(false)}>{t.welcome.saved}</button>
      </div>
    </>
  );
}
