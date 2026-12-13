/**
 * Язык надписей. t — словарь выбранного языка: читать его в момент показа, не складывать в константы модуля.
 * Выбор хранится на устройстве рядом с делами (store.ts), чтобы его знала и фоновая часть с уведомлениями.
 */
import { en } from "./en";
import { eo } from "./eo";
import { ru, type Dict } from "./ru";

export type Lang = "ru" | "en" | "eo";
export const LANGS: [Lang, string][] = [["ru", "Русский"], ["en", "English"], ["eo", "Esperanto"]];
const DICTS: Record<Lang, Dict> = { ru, en, eo };

/** Первый знакомый язык из списка браузера, иначе английский */
export function detect(wanted: readonly string[] = typeof navigator === "undefined" ? [] : (navigator.languages ?? [])): Lang {
  for (const w of wanted) {
    const l = w.slice(0, 2).toLowerCase();
    if (/^(ru|en|eo)(-|$)/i.test(w)) return l as Lang;
  }
  return "en";
}
export let lang: Lang = detect();
export let t: Dict = DICTS[lang];

export function useLang(next: Lang) {
  lang = next;
  t = DICTS[next];
  if (typeof document !== "undefined") document.documentElement?.setAttribute("lang", next);
}
useLang(lang);
