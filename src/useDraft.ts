import { useEffect, useRef, useState } from "react";

/** Сохраняет, когда ввод закончен: пока крутят колесо времени, дело не прыгает по списку */
export function useDraft<T>(value: T, commit: (v: T) => void) {
  const [draft, setDraft] = useState(value);
  const last = useRef({ draft, value, commit });
  last.current = { draft, value, commit };
  const flush = () => { const l = last.current; if (l.draft !== l.value) { l.value = l.draft; l.commit(l.draft); } };
  useEffect(() => () => flush(), []);
  return [draft, setDraft, flush] as const;
}
