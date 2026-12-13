import { useState } from "react";
import { clock, dayName, nowParts, TZ } from "./core/actions";
import { t } from "./core/lang";
import { changeLink, connectRing, disconnectRing, ringUrl, setRingNotify } from "./core/ring";
import { localDay } from "./core/schedule";
import type { Snapshot } from "./core/store";
import { Copy } from "./Sync";

export function RingSection({ s }: { s: Snapshot }) {
  const [ask, setAsk] = useState<"link" | "off" | null>(null);
  const ring = s.ring;
  const last = Math.max(0, ...s.tasks.map((x) => x.ring ?? 0));
  const when = (ms: number) => t.date.at(dayName(localDay(ms, TZ), nowParts().day), clock(ms));
  return (
    <section>
      <h2>{t.ring.title}</h2>
      {!ring ? (
        <>
          <p className="hint">{t.ring.about}</p>
          {s.sync?.on
            ? <button className="btn" onClick={() => void connectRing()}>{t.ring.connect}</button>
            : <p className="hint">{t.ring.needSync}</p>}
        </>
      ) : (
        <>
          {!s.sync?.on && <p className="error" role="alert">{t.ring.syncOff}</p>}
          <p role="status">{!last && !s.ringTested ? t.ring.sayIt : last > s.ringTested ? t.ring.last(when(last)) : t.ring.tested(when(s.ringTested))}</p>
          <Copy key={ring.link} text={ringUrl(ring.link)} label={t.ring.copy} />
          <p className="hint">{t.ring.secret}</p>
          <details open={!last && !s.ringTested}>
            <summary>{t.ring.how}</summary>
            <ol>
              {t.ring.steps.map((x) => <li key={x}>{x}</li>)}
            </ol>
          </details>
          <label className="setting"><input type="checkbox" checked={ring.notify} onChange={(e) => void setRingNotify(e.target.checked)} />{t.ring.notify}</label>
          <details>
            <summary>{t.common.more}</summary>
            {ask ? (
              <>
                <p data-busy>{ask === "link" ? t.ring.newLinkText : t.ring.offText}</p>
                <div className="chips">
                  <button className="btn main" onClick={() => { void (ask === "link" ? changeLink() : disconnectRing()); setAsk(null); }}>{ask === "link" ? t.ring.newLinkYes : t.ring.offYes}</button>
                  <button className="btn" onClick={() => setAsk(null)}>{t.common.cancel}</button>
                </div>
              </>
            ) : (
              <div className="chips">
                <button className="btn" onClick={() => setAsk("link")}>{t.ring.newLink}</button>
                <button className="btn" onClick={() => setAsk("off")}>{t.ring.off}</button>
              </div>
            )}
          </details>
        </>
      )}
    </section>
  );
}
