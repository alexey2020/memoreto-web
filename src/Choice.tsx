/** Выбор из двух: «выключено» и «включено» */
export function Choice({ label, off, on, value, set }: { label: string; off: string; on: string; value: boolean; set: (on: boolean) => unknown }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {[false, true].map((x) => (
        <button key={String(x)} className={x === value ? "chip on" : "chip"} aria-pressed={x === value} onClick={() => void set(x)}>{x ? on : off}</button>
      ))}
    </div>
  );
}
