import { useLayoutEffect, useRef } from "react";

/** Поле ровно по высоте текста, считая и перенесённые строки; max — предел, дальше прокрутка */
export function useGrow(text: string, max = Infinity) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const top = scrollY;
    el.style.height = "";
    if (text) el.style.height = `${Math.min(el.scrollHeight + el.offsetHeight - el.clientHeight, max)}px`;
    // Пока поле мерили, страница могла стать короче и сдвинуться
    if (scrollY !== top) scrollTo(0, top);
  }, [text, max]);
  return ref;
}
