import { BotImport } from "./BotImport";
import { useState } from "react";
import { clock, newId, removeCategory, saveCategory, TZ } from "./core/actions";
import { COLORS } from "./core/colors";
import { lang, t } from "./core/lang";
import { localDay } from "./core/schedule";
import { dateText } from "./core/words";
import { setStats } from "./core/usage";
import { Choice } from "./Choice";
import { DayBlocks } from "./DayBlocks";
import { RingSection } from "./Ring";
import { SyncSection } from "./Sync";
import { BackupError, makeBackup, readBackup, restoreBackup, setAutoParse, type Snapshot } from "./core/store";
import type { Category, WithId } from "./core/types";
import { BellSection } from "./Bell";
import { Told } from "./AddBar";
import { Feedback } from "./Feedback";
import { Languages } from "./Languages";
import { SunSection } from "./SunSection";
import { ZoneSection } from "./Zone";

declare const __BUILT__: number;

export function Settings({ s, fromBot }: { s: Snapshot; fromBot: boolean }) {
  const [file, setFile] = useState<{ name: string; copy: ReturnType<typeof readBackup> } | null>(null);
  const [msg, setMsg] = useState("");

  const download = async () => {
    // Тип без названия: с text/html телефон показал бы страницу вместо того, чтобы сохранить файл
    const url = URL.createObjectURL(new Blob([await makeBackup()], { type: "application/octet-stream" }));
    const a = document.createElement("a");
    const d = new Date();
    a.href = url;
    a.download = `memoreto-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setMsg(t.settings.downloaded);
  };
  const restore = async () => {
    try {
      const n = await restoreBackup(file!.copy);
      setFile(null);
      setMsg(t.settings.restored(n));
    } catch {
      setMsg(t.settings.notRestored);
    }
  };

  return (
    <div className="settings">
      <header className="plain"><h1>{t.settings.title}</h1><span className="hint">{t.settings.trial}</span></header>
      {!s.sync?.on && <p className="callout">{t.settings.onlyHere}</p>}

      <Feedback />

      {fromBot && <BotImport s={s} />}

      <section>
        <h2>{t.settings.language}</h2>
        <Languages onPick={() => setMsg("")} />
      </section>

      <section>
        <h2>{t.parse.title}</h2>
        <p>{t.parse.what}</p>
        <Choice label={t.parse.title} off={t.parse.off} on={t.parse.on} value={s.autoParse} set={setAutoParse} />
        <p className="hint">{t.parse.detail}</p>
      </section>

      <ZoneSection s={s} />

      <SunSection key={`sun ${lang}`} s={s} />

      <SyncSection key={`sync ${lang}`} s={s} />

      <BellSection key={lang} s={s} />

      <DayBlocks key={`blocks ${lang}`} s={s} />

      <section>
        <h2>{t.settings.cats}</h2>
        <ul>{s.cats.map((c) => <CatRow key={c.id} c={c} />)}</ul>
        <button className="btn" onClick={() => void saveCategory(newId(), t.settings.newCat, COLORS[s.cats.length % COLORS.length])}>{t.settings.addCat}</button>
        {s.notice?.where === "cats" && <Told notice={s.notice} />}
      </section>

      <section>
        <h2>{t.settings.backup}</h2>
        <p className="hint">{t.settings.backupHint}</p>
        <div className="chips">
          <button className="btn" onClick={() => void download()}>{t.settings.download}</button>
          <label className="btn">{t.settings.restore}
            <input type="file" accept=".html,.json,text/html,application/json" className="file" onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setMsg("");
              setFile(null);
              try { setFile({ name: f.name, copy: readBackup(await f.text()) }); } catch (x) { setMsg(x instanceof BackupError ? x.message : t.settings.notBackup); }
            }} />
          </label>
        </div>
        {file && (
          <form className="restore" onSubmit={(e) => { e.preventDefault(); void restore(); }}>
            <p>{t.settings.replaceWarn(file.name)}{s.sync?.on && t.settings.replaceSync}</p>
            {file.copy.later.length > 0 && <p>{t.settings.later(file.copy.later.map((x) => `${x.name || t.settings.otherKind} — ${x.count}`).join(", "))}</p>}
            {file.copy.broken.length > 0 && <p>{t.settings.broken(file.copy.broken.length, file.copy.broken.slice(0, 5).join(", ") + (file.copy.broken.length > 5 ? "…" : ""))}</p>}
            <div className="chips"><button className="btn main">{t.settings.replace}</button><button type="button" className="btn" onClick={() => { setFile(null); setMsg(""); }}>{t.common.cancel}</button></div>
          </form>
        )}
        {msg && <p role="status">{msg}</p>}
      </section>

      <RingSection s={s} />

      <section>
        <h2>{t.stats.title}</h2>
        <p>{t.stats.what}</p>
        <Choice label={t.stats.title} off={t.stats.off} on={t.stats.on} value={s.stats} set={setStats} />
        <p className="hint">{t.stats.detail}</p>
      </section>

      <section>
        <h2>{t.settings.server}</h2>
        <p className="hint">{s.sync?.on
          ? t.settings.serverSync
          : t.settings.serverAlone}</p>
        {s.stats && <p className="hint">{t.settings.visits}</p>}
        <p className="hint">{t.settings.phrases}</p>
        <p className="hint more">
          <a href={site("about")} target="_blank" rel="noopener">{t.welcome.about}</a>
          <a href={site("privacy")} target="_blank" rel="noopener">{t.welcome.privacy}</a>
        </p>
        <p className="hint"><a href="https://github.com/alexey2020/memoreto-web" target="_blank" rel="noreferrer">{t.settings.code}</a></p>
      </section>
      <p className="hint version">{t.settings.version(t.date.at(dateText(localDay(__BUILT__, TZ)), clock(__BUILT__)))}</p>
    </div>
  );
}

/** Страница сайта на языке надписей: русская по старому адресу, переводы — под /en/ и /eo/ */
const site = (page: string) => `https://memoreto.me${lang === "ru" ? "" : `/${lang}`}/${page}/`;

function CatRow({ c }: { c: WithId<Category> }) {
  const [name, setName] = useState(c.name);
  return (
    <li className="cat">
      <button className="swatch" aria-label={t.settings.color} onClick={() => void saveCategory(c.id, c.name, COLORS[(COLORS.indexOf(c.color) + 1) % COLORS.length], c.created)}><i className="dot" style={{ background: c.color }} /></button>
      <input aria-label={t.settings.catName} value={name} maxLength={40} onChange={(e) => { setName(e.target.value); if (e.target.value.trim()) void saveCategory(c.id, e.target.value.trim(), c.color, c.created); }} />
      <button className="x" aria-label={t.settings.removeCat(c.name)} onClick={() => void removeCategory(c.id)}>×</button>
    </li>
  );
}
