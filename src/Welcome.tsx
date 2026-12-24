import { Choice } from "./Choice";
import { t } from "./core/lang";
import { accessCode, askToSaveCode, type Snapshot } from "./core/store";
import { setStats } from "./core/usage";
import { Hint } from "./Hint";
import { Copy, Keep } from "./Sync";
import { SyncStart } from "./SyncStart";

/** Подсказка экрана «Дела», она же первое знакомство: коротко, начать можно сразу, в поле над ней */
export function Welcome({ s }: { s: Snapshot }) {
  return (
    <Hint s={s} screen="day">
      <h3>{t.welcome.kind}</h3>
      <p>{t.welcome.kindText}{s.autoParse ? t.welcome.kindEx : "."}</p>
      <h3>{t.welcome.where}</h3>
      {!s.sync?.on && <p>{t.welcome.whereText}</p>}
      <SyncStart s={s} />
      <h3>{t.stats.title}</h3>
      <p>{t.stats.what}</p>
      <Choice label={t.stats.title} off={t.stats.off} on={t.stats.on} value={s.stats} set={setStats} />
    </Hint>
  );
}

/** Без кода копия на сервере бесполезна, поэтому просьба остаётся на экране, пока её не подтвердят */
export function SaveCode() {
  return (
    <section className="welcome">
      <h2>{t.welcome.codeTitle}</h2>
      <p className="code">{accessCode()}</p>
      <p>{t.welcome.code}</p>
      <div className="chips">
        <Copy text={accessCode()} label={t.sync.copyCode} />
        <Keep />
        <button className="btn main" onClick={() => void askToSaveCode(false)}>{t.welcome.saved}</button>
      </div>
    </section>
  );
}
