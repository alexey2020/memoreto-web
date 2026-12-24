/** Рассвет и закат: считаются на устройстве, без сети. Формулы NOAA, точность — около минуты */
import { fmtMinutes, localDay, localMinutes } from "./schedule";

/** Координаты, округлённые до десятой градуса — около 10 км: на время это влияет меньше чем на минуту */
export interface Spot { lat: number; lon: number }
export const roundSpot = (lat: number, lon: number): Spot => ({ lat: Math.round(lat * 10) / 10, lon: Math.round(lon * 10) / 10 });

/** Минуты местного дня; «polarDay» — солнце не заходит, «polarNight» — не восходит */
export type Sun = { rise: number; set: number } | "polarDay" | "polarNight";

const MIN = 60_000;
const DAY = 1440 * MIN;
const RAD = Math.PI / 180;
/** Солнце восходит, когда над горизонтом показался его верхний край; атмосфера приподнимает его ещё немного */
const HORIZON = -0.833;

/** Склонение солнца в радианах и уравнение времени в минутах */
function position(ms: number): { decl: number; eq: number } {
  const c = (ms / DAY - 10957.5) / 36525;
  const l = (280.46646 + c * (36000.76983 + c * 0.0003032)) * RAD;
  const m = (357.52911 + c * (35999.05029 - c * 0.0001537)) * RAD;
  const e = 0.016708634 - c * 0.000042037;
  const center = (1.914602 - c * 0.004817) * Math.sin(m) + 0.019993 * Math.sin(2 * m) + 0.000289 * Math.sin(3 * m);
  const node = (125.04 - 1934.136 * c) * RAD;
  const long = l + (center - 0.00569 - 0.00478 * Math.sin(node)) * RAD;
  const tilt = (23.439291 - c * 0.0130042 + 0.00256 * Math.cos(node)) * RAD;
  const y = Math.tan(tilt / 2) ** 2;
  const eq = y * Math.sin(2 * l) - 2 * e * Math.sin(m) + 4 * e * y * Math.sin(m) * Math.cos(2 * l) - 0.5 * y * y * Math.sin(4 * l) - 1.25 * e * e * Math.sin(2 * m);
  return { decl: Math.asin(Math.sin(tilt) * Math.sin(long)), eq: (4 * eq) / RAD };
}

/** Рассвет и закат того светлого времени, полдень которого приходится на этот местный день */
export function sunOf(day: number, { lat, lon }: Spot, tz: string): Sun {
  const noonOf = (d: number) => { const mean = d * DAY + (720 - 4 * lon) * MIN; return mean - position(mean).eq * MIN; };
  // Там, где пояс далеко от долготы (Самоа, Кирибати), полдень по UTC попадает в соседний день
  let noon = noonOf(day);
  noon = noonOf(day + day - localDay(noon, tz));
  /** Косинус часового угла у горизонта: больше 1 — не восходит, меньше −1 — не заходит */
  const cos = (decl: number) => (Math.sin(HORIZON * RAD) - Math.sin(lat * RAD) * Math.sin(decl)) / (Math.cos(lat * RAD) * Math.cos(decl));
  const at = (side: -1 | 1): number => {
    let ms = noon;
    // Склонение и уравнение времени берём на сам момент восхода, а не на полдень
    for (let i = 0; i < 5; i++) {
      const { decl, eq } = position(ms);
      const angle = Math.acos(cos(decl)) / RAD;
      ms = noon + (position(noon).eq - eq + side * 4 * angle) * MIN;
    }
    return ms;
  };
  const rise = at(-1);
  const set = at(1);
  if (Number.isNaN(rise) || Number.isNaN(set)) return cos(position(noon).decl) > 0 ? "polarNight" : "polarDay";
  const minutes = (ms: number) => localMinutes(Math.round(ms / MIN) * MIN, tz);
  return { rise: minutes(rise), set: minutes(set) };
}

/** Время для шапки, «8:29»: там тесно, ноль впереди не нужен */
export const sunTime = (min: number) => fmtMinutes(min).replace(/^0/, "");
