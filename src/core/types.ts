import type { Rule } from "./schedule";

export interface Task {
  k: "task";
  title: string;
  note?: string;
  rule: Rule;
  cat?: string;
  /** Минуты; 0 — дело на контроле; null — ещё не оценили */
  est: number | null;
  created: number;
  /** Место в списке, если дело двигали; иначе — по created */
  pos?: number;
  /** Повторять напоминание, пока не отмечено; только у дел со временем (wake.ts) */
  nag?: boolean;
  /** Важное: в списке отмечено звездой */
  star?: boolean;
  /** Записано с кольца: когда пришло */
  ring?: number;
}
/** Отметка «сделано» отдельной записью: так два устройства не затрут отметки друг друга */
export interface Mark { k: "mark"; task: string; slot: string; at: number }
/** Напомнить об этом срабатывании ещё раз */
export interface Snooze { k: "snooze"; task: string; slot: string; until: number }
export interface Category { k: "cat"; name: string; color: string; created: number }
export interface ShopItem { k: "shop"; title: string; bought: boolean; created: number }
/** Общие настройки всех устройств; запись одна, с номером SETTINGS_ID */
export interface Shared { k: "set"; morning?: number; praise?: PraiseMode; neuro?: Neuro[]; /** Анонимная статистика; нет значения — включена */ stats?: boolean }
/** Нейрофункции, на которые человек согласился */
export type Neuro = "praise" | "parse";
export type PraiseMode = "off" | "sometimes" | "always";
/** Подключённое кольцо: секрет ссылки и ключи ящика; запись одна, с номером RING_ID */
export interface Ring { k: "ring"; link: string; pub: string; priv: string; notify: boolean }
/** Удалённая запись: нужна, чтобы об удалении узнали другие устройства */
export interface Gone { k: "gone" }
export type Data = Task | Mark | Snooze | Category | ShopItem | Shared | Ring | Gone;
export const SETTINGS_ID = "00000000000000000000000000000001";
export const RING_ID = "00000000000000000000000000000002";
/** Категория «С кольца» — с постоянным номером, чтобы два устройства не завели две */
export const RING_CAT = "00000000000000000000000000000003";
export type WithId<T> = T & { id: string };
