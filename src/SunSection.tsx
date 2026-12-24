import { useState } from "react";
import { Choice } from "./Choice";
import { t } from "./core/lang";
import { saveShared, setSpot, type Snapshot } from "./core/store";
import { roundSpot, type Spot } from "./core/sun";

/** Спросить у браузера, где мы. Точное место сразу округляем и больше нигде не держим */
const ask = () => new Promise<Spot>((ok, no) => {
  if (!navigator.geolocation) return no(new Error());
  navigator.geolocation.getCurrentPosition((p) => ok(roundSpot(p.coords.latitude, p.coords.longitude)), no, { timeout: 20_000, maximumAge: 600_000 });
});

export function SunSection({ s }: { s: Snapshot }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const find = async (ok: string) => {
    if (busy) return;
    setBusy(true);
    setMsg(t.sun.finding);
    try {
      await setSpot(await ask());
      setMsg(ok);
    } catch (e) {
      // 1 — человек или браузер отказал
      setMsg((e as GeolocationPositionError).code === 1 ? t.sun.denied : t.sun.unknown);
    }
    setBusy(false);
  };
  const turn = (on: boolean) => {
    if (on) return s.spot ? undefined : find("");
    if (busy) return;
    setMsg("");
    return setSpot(null);
  };
  return (
    <section>
      <h2>{t.sun.section}</h2>
      <h3>{t.sun.title}</h3>
      <p className="hint">{t.sun.what}</p>
      <Choice label={t.sun.title} off={t.sun.off} on={t.sun.on} value={!!s.spot} set={turn} />
      {s.spot && <button className="btn" disabled={busy} onClick={() => void find(t.sun.updated)}>{t.sun.update}</button>}
      {msg && <p role="status">{msg}</p>}
      <h3>{t.sun.moonTitle}</h3>
      <p className="hint">{t.sun.moonWhat}</p>
      <Choice label={t.sun.moonTitle} off={t.sun.off} on={t.sun.on} value={s.moon} set={(on) => saveShared({ moon: on || undefined })} />
    </section>
  );
}
