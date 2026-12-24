import { useLayoutEffect, useRef, useState } from "react";
import { t } from "./core/lang";

/** Начало заметки в списке. Не поместилась целиком — в конце последней строки стоит «ещё».
 * Помещается ли, зависит от ширины экрана, поэтому меряем, а не считаем строки.
 * Последняя видимая строка короткая — «ещё» сразу за ней; длинная — у правого края, а конец строки тает */
export function Clamp({ text, className = "" }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [more, setMore] = useState(false);
  const [after, setAfter] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const fit = () => {
      const cut = el.scrollHeight > el.clientHeight + 1;
      setMore(cut);
      setAfter(cut ? lineEnd(el) : null);
    };
    fit();
    const seen = new ResizeObserver(fit);
    seen.observe(el);
    if (el.parentElement?.parentElement) seen.observe(el.parentElement.parentElement);
    return () => seen.disconnect();
  }, [text]);
  const short = more && after !== null;
  return (
    <small className={`clamp ${className}${more ? (short ? " more short" : " more") : ""}`} style={short ? { minWidth: after! } : undefined}>
      <span ref={ref}>{text}</span>
      {more && <i aria-hidden="true" style={short ? { left: after! } : undefined}>{t.common.rest}</i>}
    </small>
  );
}

/** Где кончается последняя видимая строка, если после неё хватает места на «… ещё»; иначе null */
function lineEnd(el: HTMLElement): number | null {
  const node = el.firstChild;
  const room = el.parentElement?.parentElement?.clientWidth;
  if (!node || !room) return null;
  const range = document.createRange();
  range.selectNodeContents(node);
  const box = el.getBoundingClientRect();
  const em = parseFloat(getComputedStyle(el).fontSize) || 16;
  let top = -Infinity, right = box.left;
  for (const r of Array.from(range.getClientRects())) {
    if (r.width === 0 || r.bottom > box.bottom + 1) continue;
    if (r.top > top + 1) { top = r.top; right = r.right; } else right = Math.max(right, r.right);
  }
  if (top === -Infinity) return null;
  const x = right - box.left + 1.3 * em; // место под «…», которое дописывает сам браузер
  return x + 2.5 * em <= room - (box.left - (el.parentElement!.parentElement!.getBoundingClientRect().left)) ? x : null;
}
