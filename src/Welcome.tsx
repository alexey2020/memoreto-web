import { t } from "./core/lang";
import { accessCode, askToSaveCode, type Snapshot } from "./core/store";
import { Hint } from "./Hint";
import { Copy, Keep } from "./Sync";
import { SyncStart } from "./SyncStart";

/** Подсказка экрана «Дела», она же первое знакомство: что это и с чего начать. Коротко, чтобы первое дело было видно под ней; остальное — по нажатию */
export function Welcome({ s }: { s: Snapshot }) {
  return (
    <Hint s={s} screen="day">
      <p><b>{t.welcome.what}</b> {t.welcome.start}</p>
      <details>
        <summary>{t.welcome.more}</summary>
        <h3>{t.welcome.kind}</h3>
        <p>{t.welcome.kindText}{s.autoParse ? t.welcome.kindEx : "."}</p>
        <h3>{t.welcome.where}</h3>
        {!s.sync?.on && <p>{t.welcome.whereText}</p>}
        <SyncStart s={s} />
      </details>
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
