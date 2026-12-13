/**
 * Перетаскивание строки списка: за ручку — сразу, за саму строку — мышью, если потянуть,
 * или пальцем, если подержать. С клавиатуры — стрелками на ручке.
 * В двух колонках строку можно унести и в соседнюю.
 * Пока тянут, строки двигает только оформление; порядок записывается один раз, когда отпустили.
 */
import { useEffect, useRef } from "react";

/** У края экрана страница прокручивается сама; снизу ещё и вкладки */
const EDGE_TOP = 70;
const EDGE_BOTTOM = 130;

/** Мышь сдвинули на столько — это уже не нажатие; палец сдвинулся раньше срока — это прокрутка */
const PULL = 5;
const SLIP = 10;
const HOLD = 450;

const listen = (off: AbortController) => <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => addEventListener(type, fn, { signal: off.signal });

type Down = (e: React.PointerEvent<HTMLElement>) => void;
export interface Grip {
  /** Две полоски. Без стрелок — строку можно только унести в другую колонку, для этого в карточке есть кнопки */
  handle: { onPointerDown: Down; onKeyDown?: (e: React.KeyboardEvent<HTMLElement>) => void };
  /** Вся строка: короткое нажатие по-прежнему раскрывает карточку */
  row: { onPointerDown: Down };
}

/** Отпустили после перетаскивания — это не нажатие, карточку не раскрываем */
function skipClick() {
  const off = new AbortController();
  const stop = () => off.abort();
  addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); stop(); }, { capture: true, signal: off.signal });
  addEventListener("pointerdown", stop, { capture: true, signal: off.signal });
  setTimeout(stop, 300);
}

/** Соседняя колонка: какие строки туда можно и что сделать, когда положили на место to */
export interface Across { can: (i: number) => boolean; drop: (i: number, to: number) => void }

/**
 * ids — строки списка сверху вниз; move получает дело и его новое место. Без move порядок в списке не меняют.
 * Колонки отмечены data-zone, а список, в который кладут, — data-drop.
 */
export function useDrag(ids: string[], move?: (id: string, to: number) => void, across?: Across): (i: number) => Grip | undefined {
  const stop = useRef<(() => void) | null>(null);
  /** Строку уже тянут пальцем: страница под ним стоит */
  const held = useRef(false);
  useEffect(() => {
    // Слушатель нужен заранее: добавленный посреди касания Safari не слушается
    const still = (e: TouchEvent) => { if (held.current && e.cancelable) e.preventDefault(); };
    addEventListener("touchmove", still, { passive: false });
    return () => { removeEventListener("touchmove", still); stop.current?.(); };
  }, []);
  const sorting = !!move && ids.length > 1;

  /** byRow — тянут за саму строку, а не за ручку */
  const start = (row: HTMLElement | null, pointer: number, startX: number, startY: number, from: number, byRow: boolean) => {
    const rows = [...(row?.parentElement?.children ?? [])] as HTMLElement[];
    if (!row || rows.length !== ids.length) return;
    const boxes = rows.map((r) => r.getBoundingClientRect());
    const own = boxes[from];
    const home = row.closest("[data-zone]");
    const other = across?.can(from) ? [...document.querySelectorAll<HTMLElement>("[data-zone]")].find((z) => z !== home) : undefined;
    // Строка не выходит за свой список, а если её можно унести — за обе колонки
    const limits = other ? [home!, other].map((z) => z.getBoundingClientRect()) : [boxes[0], boxes[boxes.length - 1]];
    const top = Math.min(...limits.map((b) => b.top)) - own.top;
    const bottom = Math.max(...limits.map((b) => b.bottom)) - own.bottom;
    const left = Math.min(...limits.map((b) => b.left)) - own.left;
    const right = Math.max(...limits.map((b) => b.right)) - own.right;
    const startScroll = scrollY;
    let x = startX;
    /** Место в соседней колонке, если строка сейчас над ней */
    let there: number | null = null;
    const unmark = () => document.querySelectorAll(".before, .after").forEach((r) => r.classList.remove("before", "after"));
    const look = () => {
      if (!other) return;
      const box = other.getBoundingClientRect();
      const over = box.left > own.left ? x >= box.left : x <= box.right;
      unmark();
      there = null;
      other.classList.toggle("over", over);
      if (!over) return;
      const list = [...(other.querySelector("[data-drop]")?.children ?? [])];
      const next = list.findIndex((r) => { const b = r.getBoundingClientRect(); return y < (b.top + b.bottom) / 2; });
      there = next < 0 ? list.length : next;
      if (next < 0) list.at(-1)?.classList.add("after");
      else list[next].classList.add("before");
    };
    let y = startY;
    let to = from;
    let frame = 0;

    const draw = () => {
      const dy = Math.min(bottom, Math.max(top, y - startY + scrollY - startScroll));
      const dx = other ? Math.min(right, Math.max(left, x - startX)) : 0;
      row.style.transform = `translate(${dx}px, ${dy}px)`;
      look();
      to = from;
      rows.forEach((r, i) => {
        if (i === from) return;
        const mid = (boxes[i].top + boxes[i].bottom) / 2;
        const shift = !sorting || there !== null ? 0 : i > from && own.bottom + dy > mid ? -own.height : i < from && own.top + dy < mid ? own.height : 0;
        if (shift) to += i > from ? 1 : -1;
        r.style.transform = shift ? `translateY(${shift}px)` : "";
      });
    };
    const roll = () => {
      const over = y < EDGE_TOP ? y - EDGE_TOP : y > innerHeight - EDGE_BOTTOM ? y - innerHeight + EDGE_BOTTOM : 0;
      // Нажали у края и ещё не тянули — страница стоит
      if (over && Math.abs(y - startY) > 4) {
        scrollBy(0, Math.max(-14, Math.min(14, over / 5)));
        draw();
      }
      frame = requestAnimationFrame(roll);
    };
    const off = new AbortController();
    const end = (save: boolean) => {
      off.abort();
      cancelAnimationFrame(frame);
      stop.current = null;
      held.current = false;
      if (byRow) skipClick();
      rows.forEach((r) => (r.style.transform = ""));
      row.classList.remove("drag");
      row.parentElement?.classList.remove("sorting");
      other?.classList.remove("over");
      unmark();
      if (!save) return;
      if (there !== null) across!.drop(from, there);
      else if (to !== from) move!(ids[from], to);
    };
    stop.current = () => end(false);
    const on = listen(off);
    on("pointermove", (m) => { if (m.pointerId === pointer) { x = m.clientX; y = m.clientY; draw(); } });
    on("pointerup", (m) => { if (m.pointerId === pointer) end(true); });
    on("pointercancel", (m) => { if (m.pointerId === pointer) end(false); });
    on("keydown", (k) => { if (k.key === "Escape") end(false); });
    on("blur", () => end(false));
    on("contextmenu", (m) => m.preventDefault());
    held.current = true;
    row.classList.add("drag");
    row.parentElement!.classList.add("sorting");
    frame = requestAnimationFrame(roll);
  };

  const ready = (e: React.PointerEvent<HTMLElement>) => e.button === 0 && e.isPrimary && !stop.current;
  /** Ждём, что это: нажатие, прокрутка или перетаскивание */
  const wait = (e: React.PointerEvent<HTMLElement>, from: number) => {
    const row = e.currentTarget.closest("li");
    const { pointerId, clientX, clientY } = e;
    const mouse = e.pointerType === "mouse";
    const off = new AbortController();
    let [x, y] = [clientX, clientY];
    const cancel = () => { off.abort(); clearTimeout(timer); stop.current = null; };
    const go = () => { cancel(); start(row, pointerId, mouse ? clientX : x, mouse ? clientY : y, from, true); };
    const timer = mouse ? undefined : setTimeout(go, HOLD);
    stop.current = cancel;
    const on = listen(off);
    on("pointermove", (m) => {
      if (m.pointerId !== pointerId) return;
      [x, y] = [m.clientX, m.clientY];
      const far = Math.hypot(x - clientX, y - clientY);
      if (mouse && far > PULL) go();
      else if (!mouse && far > SLIP) cancel();
    });
    for (const type of ["pointerup", "pointercancel", "blur"] as const) on(type, cancel);
  };

  return (i) => (!sorting && !across?.can(i) ? undefined : {
    row: { onPointerDown: (e) => { if (ready(e)) wait(e, i); } },
    handle: {
      onPointerDown: (e) => { if (ready(e)) start(e.currentTarget.closest("li"), e.pointerId, e.clientX, e.clientY, i, false); },
      onKeyDown: !sorting ? undefined : (e) => {
        const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : -1;
        if (to < 0 || to >= ids.length || stop.current) return;
        e.preventDefault();
        const grip = e.currentTarget;
        move!(ids[i], to);
        // Строка переехала в другое место страницы, и выделение могло потеряться
        requestAnimationFrame(() => grip.focus());
      },
    },
  });
}
