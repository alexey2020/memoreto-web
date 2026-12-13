import { t } from "./core/lang";
import type { Snapshot } from "./core/store";

const ICON = {
  moving: "M13.5 8a5.5 5.5 0 1 1-1.7-4M13.5 1.5V4.5H10.5",
  ok: "M3 8.5 6.5 12 13 4.5",
  offline: "M5.2 5.2A3.6 3.6 0 0 0 4.5 12.5H11.5M13.6 11.6A2.9 2.9 0 0 0 11.8 6.8 4 4 0 0 0 7.6 4M2 2 14 14",
  error: "M4 4 12 12M12 4 4 12",
};

/** Чем закончился обмен с сервером: виден из любого раздела, у вкладки «Настройки» */
export function SyncIcon({ s }: { s: Snapshot }) {
  if (!s.sync?.on) return null;
  const now = s.moving ? "moving" : s.sync.state;
  return <svg className={`sync ${now}`} viewBox="0 0 16 16" role="img" aria-label={t.sync.icon[now]}><path d={ICON[now]} /></svg>;
}
