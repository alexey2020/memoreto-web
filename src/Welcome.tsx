import { Choice } from "./Choice";
import { t } from "./core/lang";
import { NEURO, setNeuro } from "./core/neuro";
import { closeWelcome, type Snapshot } from "./core/store";
import { setStats } from "./core/usage";

/** Первое знакомство: коротко о приватности и два выключателя, без перечня возможностей. Вводить дела можно сразу, поле — над ним. */
export function Welcome({ s }: { s: Snapshot }) {
  return (
    <section className="welcome">
      <h2>{t.welcome.title}</h2>
      <p>{t.welcome.privacy}</p>
      <h3>{t.neuro.title}</h3>
      <p>{t.welcome.neuro}</p>
      <Choice label={t.neuro.title} off={t.neuro.off} on={t.neuro.on} value={NEURO.every((f) => s.neuro.includes(f))} set={(on) => setNeuro(on)} />
      <h3>{t.stats.title}</h3>
      <p>{t.stats.what}</p>
      <Choice label={t.stats.title} off={t.stats.off} on={t.stats.on} value={s.stats} set={setStats} />
      <p>{t.welcome.later}</p>
      <div className="chips">
        <button className="btn main" onClick={() => void closeWelcome()}>{t.welcome.ok}</button>
        <a className="btn" href="#neuro">{t.welcome.settings}</a>
      </div>
    </section>
  );
}
