import { useEffect, useMemo } from "react";
import { t } from "./core/lang";
import { DEVICE_TZ, saveShared, type Snapshot } from "./core/store";

/** «UTC+01:00»: смещение пояса сейчас, в минутах и словами */
function offset(zone: string, now: number): [number, string] {
  const name = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const m = /([+-])(\d{2}):?(\d{2})?/.exec(name);
  const min = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : 0;
  return [min, m ? `UTC${m[1]}${m[2]}:${m[3] ?? "00"}` : "UTC+00:00"];
}

function zones(keep: string[]): { zone: string; label: string }[] {
  const all = (Intl as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  const now = Date.now();
  return [...new Set([...all, ...keep])]
    .map((zone) => { const [min, text] = offset(zone, now); return { zone, min, label: `${text} ${zone.replace(/_/g, " ")}` }; })
    .sort((a, b) => a.min - b.min || a.zone.localeCompare(b.zone));
}

export function ZoneSection({ s }: { s: Snapshot }) {
  // Пояс ещё не выбран — берём часы устройства, на котором открыли настройки, и он становится общим
  useEffect(() => { if (s.zone === null) void saveShared({ zone: DEVICE_TZ }); }, [s.zone]);
  const zone = s.zone ?? DEVICE_TZ;
  const list = useMemo(() => zones([zone, DEVICE_TZ]), [zone]);
  return (
    <section>
      <h2>{t.settings.zone}</h2>
      <select className="zone" aria-label={t.settings.zone} value={zone} onChange={(e) => void saveShared({ zone: e.target.value })}>
        {list.map((z) => <option key={z.zone} value={z.zone}>{z.label}</option>)}
      </select>
      <p className="hint">{t.settings.zoneHint}</p>
    </section>
  );
}
