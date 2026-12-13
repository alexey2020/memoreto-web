import { BotImport } from "./BotImport";
import { useEffect, useRef, useState } from "react";
import { CodeInput } from "./CodeInput";
import { clock, newId, removeCategory, saveCategory, TZ } from "./core/actions";
import { COLORS } from "./core/colors";
import { LANGS, lang, t, type Lang } from "./core/lang";
import { localDay } from "./core/schedule";
import { dateText } from "./core/words";
import { setNeuro } from "./core/neuro";
import { setStats } from "./core/usage";
import { Choice } from "./Choice";
import { RingSection } from "./Ring";
import { CodeBox, SyncSection } from "./Sync";
import { BackupError, eraseAll, makeBackup, restoreBackup, saveShared, setLang, type Snapshot } from "./core/store";
import type { Category, WithId } from "./core/types";
import { BellSection } from "./Bell";
import { Feedback } from "./Feedback";
import { NoticeLine } from "./AddBar";

declare const __BUILT__: number;

export function Settings({ s, fromBot, toNeuro }: { s: Snapshot; fromBot: boolean; toNeuro: boolean }) {
  const neuro = useRef<HTMLElement>(null);
  const smart = s.neuro.includes("praise");
  useEffect(() => { if (toNeuro) neuro.current?.scrollIntoView(); }, [toNeuro]);
  const [shown, setShown] = useState(false);
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [typed, setTyped] = useState("");
  const [msg, setMsg] = useState("");
  const [erasing, setErasing] = useState(false);

  const download = async () => {
    const url = URL.createObjectURL(new Blob([await makeBackup()], { type: "application/json" }));
    const a = document.createElement("a");
    const d = new Date();
    a.href = url;
    a.download = `memoreto-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setShown(true);
    setMsg(t.settings.downloaded);
  };
  const restore = async () => {
    try {
      const n = await restoreBackup(file!.text, typed);
      setFile(null);
      setTyped("");
      setMsg(t.settings.restored(n));
    } catch (e) {
      setMsg(e instanceof BackupError ? e.message : t.settings.notRestored);
    }
  };

  return (
    <div className="settings">
      <header className="plain"><h1>{t.settings.title}</h1><span className="hint">{t.settings.trial}</span></header>
      <p className="callout">{s.sync?.on ? t.settings.syncNew : t.settings.onlyHere}</p>

      <Feedback />

      {fromBot && <BotImport s={s} />}

      <section>
        <h2>{t.settings.language}</h2>
        <div className="chips" role="group" aria-label={t.settings.language}>
          {LANGS.map(([l, name]: [Lang, string]) => (
            <button key={l} className={l === lang ? "chip on" : "chip"} aria-pressed={l === lang} lang={l} onClick={() => { setMsg(""); void setLang(l); }}>{name}</button>
          ))}
        </div>
      </section>

      <BellSection key={lang} s={s} />

      <section ref={neuro}>
        <h2>{t.neuro.title}</h2>
        <p>{t.neuro.about}</p>
        {(["praise", "parse"] as const).map((f) => (
          <div key={f}>
            <h3>{t.neuro[f].title}</h3>
            <p>{t.neuro[f].what}</p>
            <Choice label={t.neuro[f].title} off={t.neuro[f].off} on={t.neuro[f].on} value={s.neuro.includes(f)} set={(on) => setNeuro(on, [f])} />
            {f === "praise" && smart && s.praise === "off" && <p>{t.neuro.silent}</p>}
            <p className="hint">{t.neuro[f].privacy}</p>
          </div>
        ))}
        <p className="hint">{t.neuro.privacy}</p>
      </section>

      <section>
        <h2>{t.settings.praise}</h2>
        <p className="hint">{smart ? t.neuro.praiseOn : t.settings.praiseHint}</p>
        <div className="chips" role="group" aria-label={t.settings.praise}>
          {(["off", "sometimes", "always"] as const).map((m) => (
            <button key={m} className={m === s.praise ? "chip on" : "chip"} aria-pressed={m === s.praise} onClick={() => void saveShared({ praise: m })}>{t.settings.praiseModes[m]}</button>
          ))}
        </div>
      </section>

      <section>
        <h2>{t.stats.title}</h2>
        <p>{t.stats.what}</p>
        <Choice label={t.stats.title} off={t.stats.off} on={t.stats.on} value={s.stats} set={setStats} />
        <p className="hint">{t.stats.detail}</p>
      </section>

      <section>
        <h2>{t.settings.cats}</h2>
        <ul>{s.cats.map((c) => <CatRow key={c.id} c={c} />)}</ul>
        <button className="btn" onClick={() => void saveCategory(newId(), t.settings.newCat, COLORS[s.cats.length % COLORS.length])}>{t.settings.addCat}</button>
        {s.notice?.undo && <NoticeLine s={s} hint="" />}
      </section>

      <SyncSection key={`sync ${lang}`} s={s} />

      <RingSection s={s} />

      <section>
        <h2>{t.settings.backup}</h2>
        <p className="hint">{t.settings.backupHint}</p>
        <div className="chips">
          <button className="btn" onClick={() => void download()}>{t.settings.download}</button>
          <label className="btn">{t.settings.restore}
            <input type="file" accept=".json,application/json" className="file" onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) { setFile({ name: f.name, text: await f.text() }); setMsg(""); }
            }} />
          </label>
        </div>
        <CodeBox shown={shown} setShown={setShown} hint={t.settings.backupCode} />
        {file && (
          <form className="restore" onSubmit={(e) => { e.preventDefault(); void restore(); }}>
            <p>{t.settings.replaceWarn(file.name)}{s.sync?.on && t.settings.replaceSync}</p>
            <p className="hint">{t.settings.copyCode}:</p>
            <CodeInput value={typed} onChange={setTyped} label={t.settings.copyCode} />
            <div className="chips"><button className="btn main" disabled={!typed.trim()}>{t.settings.replace}</button><button type="button" className="btn" onClick={() => { setFile(null); setMsg(""); }}>{t.common.cancel}</button></div>
          </form>
        )}
        {msg && <p role="status">{msg}</p>}
      </section>

      <section>
        <h2>{t.settings.erase}</h2>
        <p className="hint">{s.sync?.on ? t.settings.eraseSync : t.settings.eraseAlone}</p>
        {erasing ? (
          <div className="chips" data-busy>
            <button className="btn danger" onClick={async () => { await eraseAll(); setErasing(false); setShown(false); setMsg(""); }}>{t.settings.eraseSure}</button>
            <button className="btn" onClick={() => setErasing(false)}>{t.common.cancel}</button>
          </div>
        ) : <button className="btn danger" onClick={() => setErasing(true)}>{t.settings.erase}</button>}
      </section>

      <section>
        <h2>{t.settings.server}</h2>
        <p className="hint">{s.sync?.on
          ? t.settings.serverSync
          : t.settings.serverAlone}</p>
        {s.neuro.length > 0 && <p className="hint">{t.neuro.server}</p>}
        {s.stats && <p className="hint">{t.settings.visits}</p>}
        {!s.neuro.includes("parse") && <p className="hint">{t.settings.phrases}</p>}
        <p className="hint"><a href="https://github.com/alexey2020/memoreto-web" target="_blank" rel="noreferrer">{t.settings.code}</a></p>
      </section>
      <p className="hint version">{t.settings.version(t.date.at(dateText(localDay(__BUILT__, TZ)), clock(__BUILT__)))}</p>
    </div>
  );
}

function CatRow({ c }: { c: WithId<Category> }) {
  const [name, setName] = useState(c.name);
  return (
    <li className="cat">
      <button className="swatch" aria-label={t.settings.color} onClick={() => void saveCategory(c.id, c.name, COLORS[(COLORS.indexOf(c.color) + 1) % COLORS.length], c.created)}><i className="dot" style={{ background: c.color }} /></button>
      <input aria-label={t.settings.catName} value={name} maxLength={40} onChange={(e) => { setName(e.target.value); if (e.target.value.trim()) void saveCategory(c.id, e.target.value.trim(), c.color, c.created); }} />
      <button className="x" aria-label={t.settings.removeCat(c.name)} onClick={() => void removeCategory(c.id, c.name)}>×</button>
    </li>
  );
}
