import { useEffect, useState } from "react";
import { t } from "./core/lang";
import { hasPassword, setPlace, type Screen, type Snapshot } from "./core/store";
import { HintButton } from "./Hint";
import { LockButton } from "./Lock";

/** Тестовая версия — та же программа на другом адресе, test.memoreto.me */
const TEST = location.hostname.startsWith("test.");

/** Строка над всеми экранами: как человек назвал этот Memoreto («Личное», «Работа») и «?» справки. Название правится на месте, общее для связанных устройств */
export function Place({ s, screen }: { s: Snapshot; screen?: Screen }) {
  // Пока правят, в поле то, что пишут, а не то, что пришло с другого устройства
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? s.place;
  useEffect(() => { document.title = [s.place, TEST ? "Memoreto тест" : "Memoreto"].filter(Boolean).join(" — "); }, [s.place]);
  return (
    <div className="place">
      <label>
        <span className="fits" data-text={text || "Memoreto"}>
          <input value={text} placeholder="Memoreto" aria-label={t.start.place} title={t.start.place} size={1} maxLength={40} enterKeyHint="done" autoComplete="off"
            onFocus={() => setTyped(s.place)} onBlur={() => setTyped(null)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
            onChange={(e) => { setTyped(e.target.value); void setPlace(e.target.value); }} />
        </span>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13l.6-2.8 7-7a1.3 1.3 0 0 1 1.9 0l.3.3a1.3 1.3 0 0 1 0 1.9l-7 7z" /></svg>
      </label>
      {TEST && <span className="trial">{t.start.test}</span>}
      {hasPassword() && <LockButton />}
      {/* Справка экрана — справа в этой же строке; у «Настроек» её нет */}
      {screen && <HintButton s={s} screen={screen} />}
    </div>
  );
}
