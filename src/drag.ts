/**
 * Перетаскивание строки списка: за ручку — сразу, за саму строку — мышью, если потянуть,
 * или пальцем, если подержать. С клавиатуры — стрелками на ручке.
 * Строку можно унести и в другой список: в соседнюю колонку или в другой блок той же колонки.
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

/** Другие списки: куда можно унести строку i и что сделать, когда положили в список to на место at */
export interface Across { to: (i: number) => string[]; drop: (i: number, to: string, at: number) => void }

/**
 * ids — строки списка сверху вниз; move получает дело и его новое место. Без move порядок в списке не меняют.
 * Колонки отмечены data-zone, блок, в который можно положить, — data-target с его именем, а список в нём — data-drop.
 * Пустой блок (.hollow) виден, только пока тянут.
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
    const names = across?.to(from) ?? [];
    // Пустые блоки появляются сразу, ещё до замеров
    const was = row.getBoundingClientRect().top;
    if (names.length) document.documentElement.classList.add("dragging");
    const boxes = rows.map((r) => r.getBoundingClientRect());
    const own = boxes[from];
    const home = row.closest("[data-zone]");
    const mine = row.closest("[data-target]");
    /** Свой блок: подсвечен, пока строка остаётся в нём */
    const block = mine ?? row.closest("section");
    const targets = [...document.querySelectorAll<HTMLElement>("[data-target]")].filter((z) => z !== mine && names.includes(z.dataset.target!));
    const zones = [...new Set(targets.map((z) => z.closest("[data-zone]")).filter((z) => z && z !== home))] as HTMLElement[];
    // Строка не выходит за свой список и за места, куда её можно унести
    const limits = [boxes[0], boxes[boxes.length - 1], ...targets.map((z) => z.getBoundingClientRect()), ...(zones.length && home ? [home, ...zones] : []).map((z) => z.getBoundingClientRect())];
    const top = Math.min(...limits.map((b) => b.top)) - own.top;
    const bottom = Math.max(...limits.map((b) => b.bottom)) - own.bottom;
    const left = Math.min(...limits.map((b) => b.left)) - own.left;
    const right = Math.max(...limits.map((b) => b.right)) - own.right;
    const startScroll = scrollY;
    // Пустой блок выше мог сдвинуть строку: она остаётся под пальцем
    const y0 = startY;
    startY += own.top - was;
    let x = startX;
    /** Куда положат, если отпустить сейчас */
    let there: { to: string; at: number } | null = null;
    const unmark = () => document.querySelectorAll(".before, .after, .over").forEach((r) => r.classList.remove("before", "after", "over"));
    /** В соседней колонке годится любое место по высоте — берём ближайший блок; в своей — только над самим блоком */
    const pick = (): HTMLElement | undefined => {
      const zone = zones.find((z) => { const b = z.getBoundingClientRect(); return b.left > own.left ? x >= b.left : x <= b.right; });
      const near = (z: HTMLElement) => { const b = z.getBoundingClientRect(); return y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0; };
      if (zone) return targets.filter((z) => z.closest("[data-zone]") === zone).sort((a, b) => near(a) - near(b))[0];
      if (zones.length && home) { const b = home.getBoundingClientRect(); if (x < b.left || x > b.right) return; }
      // Блок с одним заголовком невысок: рядом с ним — тоже над ним
      return targets.filter((z) => z.closest("[data-zone]") === home && near(z) < 24).sort((a, b) => near(a) - near(b))[0];
    };
    const look = () => {
      if (!targets.length) return;
      unmark();
      zones.forEach((z) => z.classList.remove("over"));
      there = null;
      const target = pick();
      if (!target) return void block?.classList.add("over");
      target.classList.add("over");
      const list = [...(target.querySelector("[data-drop]")?.children ?? [])];
      const next = list.findIndex((r) => { const b = r.getBoundingClientRect(); return y < (b.top + b.bottom) / 2; });
      there = { to: target.dataset.target!, at: next < 0 ? list.length : next };
      if (next < 0) list.at(-1)?.classList.add("after");
      else list[next].classList.add("before");
    };
    let y = y0;
    let to = from;
    let frame = 0;

    const draw = () => {
      const dy = Math.min(bottom, Math.max(top, y - startY + scrollY - startScroll));
      const dx = zones.length ? Math.min(right, Math.max(left, x - startX)) : 0;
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
      document.documentElement.classList.remove("dragging");
      unmark();
      if (!save) return;
      if (there !== null) across!.drop(from, there.to, there.at);
      else if (to !== from) move!(ids[from], to);
    };
    stop.current = () => end(false);
    const on = listen(off);
    on("pointermove", (m) => { if (m.pointerId === pointer) { x = m.clientX; y = m.clientY; draw(); } });
    on("pointerup", (m) => { if (m.pointerId === pointer) end(true); });
    on("pointercancel", (m) => { if (m.pointerId === pointer) end(false); });
    on("keydown", (k) => { if (k.key === "Escape") { k.preventDefault(); end(false); } });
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

  return (i) => (!sorting && !across?.to(i).length ? undefined : {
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
