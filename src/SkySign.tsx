import type { Sky } from "./core/sky";

/** Солнце: рядом с рассветом и у равноденствий с солнцестояниями */
export const SunSign = () => <svg className="sun" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.9" /><path d="M8 1.6v1.3M8 13.1v1.3M1.6 8h1.3M13.1 8h1.3M3.5 3.5l.9.9M11.6 11.6l.9.9M12.5 3.5l-.9.9M4.4 11.6l-.9.9" /></svg>;

/** Освещённая часть Луны */
const LIT: Partial<Record<Sky["what"], string>> = { first: "M8 2.5a5.5 5.5 0 0 1 0 11z", full: "M8 2.5a5.5 5.5 0 0 1 0 11a5.5 5.5 0 0 1 0-11z", last: "M8 2.5a5.5 5.5 0 0 0 0 11z" };
export const SkySign = ({ what }: { what: Sky["what"] }) => what === "new" || what in LIT
  ? <svg className="moon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2" />{LIT[what] && <path d={LIT[what]} />}</svg>
  : <SunSign />;
