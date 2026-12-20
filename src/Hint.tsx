import type { ReactNode } from "react";
import { t } from "./core/lang";
import { setHint, type Screen, type Snapshot } from "./core/store";

/** «?» вверху каждого экрана открывает и закрывает его подсказку. Сама она не появляется и не исчезает */
export function HintButton({ s, screen }: { s: Snapshot; screen: Screen }) {
  const open = s.hints.includes(screen);
  return <button className={open ? "help on" : "help"} aria-label={t.hint.label} title={t.hint.label} aria-expanded={open} onClick={() => void setHint(screen, !open)}><span>?</span></button>;
}

export function Hint({ s, screen, text, children }: { s: Snapshot; screen: Screen; text?: string; children?: ReactNode }) {
  return s.hints.includes(screen) ? <Open>{text && <Paragraphs text={text} />}{children}</Open> : null;
}

/** Слово в [скобках] ведёт в «Настройки» Memoreto */
export const Paragraphs = ({ text }: { text: string }) => text.split("\n\n").map((x) => (
  <p key={x}>{x.split(/\[(.+?)\]/).map((part, i) => (i % 2 ? <a key={i} href="#settings" onClick={() => scrollTo(0, 0)}>{part}</a> : part))}</p>
));

function Open({ children }: { children: ReactNode }) {
  return (
    <section className="welcome" aria-label={t.hint.label}>
      {children}
      <p className="hint">{t.hint.again}</p>
    </section>
  );
}
