import type { Rule } from "./schedule";

export interface Task {
  k: "task";
  title: string;
  note?: string;
  rule: Rule;
  cat?: string;
  /** Свой блок на экране дня (blocks.ts). Дело со временем стоит в «По времени» и с ним */
  block?: string;
  /** Минуты; 0 — дело на контроле; null — ещё не оценили */
  est: number | null;
  created: number;
  /** Место в списке, если дело двигали; иначе — по created */
  pos?: number;
  /** Повторять напоминание, пока не отмечено; только у дел со временем (wake.ts) */
  nag?: boolean;
  /** Ежемесячное или ежегодное «до отметки»: с какого дня считать неотмеченные разы, если таким его сделали не сразу */
  since?: number;
  /** Событие, а не дело: отмечать нечего, стоит на своём дне. Перенос, оценка, цель и «пока не отмечу» хранятся, но не действуют (isEvent в day.ts) */
  event?: boolean;
  /** Событие: до скольких идёт, "HH:MM". Действует, только если время начала одно; раньше начала — значит, на следующий день (endOf в day.ts) */
  end?: string;
  /** Важное: в списке отмечено звездой */
  star?: boolean;
  /** Записано с кольца: когда пришло */
  ring?: number;
  /** Шаг к этой цели */
  goal?: string;
  /** Повторяющееся дело: отдельный раз перенесли на другой день. Номер раза → "YYYY-MM-DD" */
  moved?: Record<string, string>;
  /** В работе: номер раза → когда начали. Действует в тот же день (working в day.ts) */
  started?: Record<string, number>;
}
/** Цель на год (goals.ts) */
export interface Goal {
  k: "goal";
  title: string;
  year: number;
  /** «Как пойму, что получилось» */
  proof?: string;
  note?: string;
  /** В фокусе; число — квартал, на который её выбрали */
  focus?: number;
  /** Когда достигнута */
  done?: number;
  created: number;
  pos?: number;
}
/** Отметка «сделано» отдельной записью: так два устройства не затрут отметки друг друга */
export interface Mark { k: "mark"; task: string; slot: string; at: number; /** Этот раз не сделан, а удалён: его нигде не видно, остальные на месте */ off?: boolean }
/** Напомнить об этом срабатывании ещё раз */
export interface Snooze { k: "snooze"; task: string; slot: string; until: number }
export interface Category { k: "cat"; name: string; color: string; created: number }
/** Свой блок экрана дня: «Личное» */
export interface Block { k: "block"; name: string; created: number }
/** Заметка: текст хранится знак в знак */
export interface Note { k: "note"; text: string; created: number }
/** Столько знаков точно поместится в запись на сервере (LIMITS.blob в worker/space.ts) */
export const MAX_NOTE = 50_000;
/** Покупка. Раздела больше нет, записи храним (shopnote.ts). moved — уже сложена в заметку */
export interface ShopItem { k: "shop"; title: string; bought: boolean; created: number; moved?: boolean }
/** Общие настройки всех устройств; запись одна, с номером SETTINGS_ID */
export interface Shared { k: "set"; morning?: number; praise?: PraiseMode; neuro?: Neuro[]; /** Выключатель анонимной статистики. Её убрали 30.12.2026, в данных прежних версий он остался: ничего не делает */ stats?: boolean; /** Как человек назвал этот Memoreto: «Личное», «Работа» */ place?: string; /** Часовой пояс, общий для всех устройств: Europe/Luxembourg */ zone?: string; /** Показывать фазы Луны, равноденствия и солнцестояния; нет значения — нет */ moon?: boolean; /** Место для рассвета и заката, округлённое примерно до 10 км; нет — рассвет и закат выключены */ spot?: { lat: number; lon: number }; /** Авторазбор фраз в поле нового дела: «завтра в 10 врач»; нет значения — выключен, всё вписанное — название */ autoParse?: boolean; /** Порядок блоков дня: встроенные имена и номера своих (blocks.ts) */ order?: string[]; /** Порядок категорий: их номера; каких здесь нет, те в конце */ catOrder?: string[]; /** Не показывать цели на экране дня */ hideGoals?: boolean; /** Подсказка для пароля и код, к паролю которого она написана: код сменили — она уже не о том пароле */ hint?: { text: string; code: string }; /** Делам, записанным до переноса по умолчанию, он уже включён (carry.ts) */ carried?: boolean }
/** Нейропохвала и нейроразбор убраны 18.12.2026. Настройки остались в данных прежних версий: читаем, но ничего не делаем */
export type Neuro = "praise" | "parse";
export type PraiseMode = "off" | "sometimes" | "always";
/** Подключённое кольцо: секрет ссылки и ключи ящика; запись одна, с номером RING_ID */
export interface Ring { k: "ring"; link: string; pub: string; priv: string; notify: boolean }
/** Удалённая запись: нужна, чтобы об удалении узнали другие устройства */
export interface Gone { k: "gone" }
export type Data = Task | Mark | Snooze | Category | Block | ShopItem | Goal | Note | Shared | Ring | Gone;
export const SETTINGS_ID = "00000000000000000000000000000001";
export const RING_ID = "00000000000000000000000000000002";
/** Заметка, куда сложены покупки, — с постоянным номером, чтобы два устройства не завели две */
export const SHOP_NOTE_ID = "00000000000000000000000000000004";
/** Категория «С кольца» — с постоянным номером, чтобы два устройства не завели две */
export const RING_CAT = "00000000000000000000000000000003";
export type WithId<T> = T & { id: string };
