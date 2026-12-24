/** Фазы Луны, равноденствия и солнцестояния: считаются на устройстве. Формулы из книги Ж. Меёса «Астрономические алгоритмы», главы 27 и 49 */
import { dayParts, localDay, localMinutes } from "./schedule";

export type Phase = "new" | "first" | "full" | "last";
export type Turn = "march" | "june" | "september" | "december";
export interface Sky { day: number; min: number; what: Phase | Turn }

const PHASES: Phase[] = ["new", "first", "full", "last"];
const TURNS: Turn[] = ["march", "june", "september", "december"];
const sin = (deg: number) => Math.sin((deg * Math.PI) / 180);
const cos = (deg: number) => Math.cos((deg * Math.PI) / 180);
/** Формулы дают равномерное время: в наши годы оно спешит относительно часов на 69–70 секунд */
const toMs = (jde: number) => (jde - 2440587.5) * 86_400_000 - 69_500;

/** Сдвиги от средней фазы, в стотысячных долях суток: [новолуние, полнолуние, четверти, M, M′, F] */
const MOON: [number, number, number, number, number, number][] = [
  [-40720, -40614, -62801, 0, 1, 0], [17241, 17302, 17172, 1, 0, 0], [1608, 1614, 862, 0, 2, 0], [1039, 1043, 804, 0, 0, 2],
  [739, 734, 454, -1, 1, 0], [-514, -515, -1183, 1, 1, 0], [208, 209, 204, 2, 0, 0], [-111, -111, -180, 0, 1, -2],
  [-57, -57, -70, 0, 1, 2], [56, 56, 27, 1, 2, 0], [-42, -42, -40, 0, 3, 0], [42, 42, 32, 1, 0, 2],
  [38, 38, 32, 1, 0, -2], [-24, -24, -34, -1, 2, 0], [0, 0, -28, 2, 1, 0],
];
/** Влияние планет: [размер, начало, шаг] */
const PLANETS = [[32.5, 299.77, 0.107408], [16.5, 251.88, 0.016321], [16.4, 251.83, 26.651886], [12.6, 349.42, 36.412478], [11, 84.66, 18.206239]];

/** Момент фазы. k — номер лунного месяца от января 2000 года, четверть шага — следующая фаза */
function phaseAt(k: number): number {
  const c = k / 1236.85;
  const kind = (((k * 4) % 4) + 4) % 4;
  const e = 1 - 0.002516 * c;
  const m = 2.5534 + 29.1053567 * k;
  const mm = 201.5643 + 385.81693528 * k + 0.0107582 * c * c;
  const f = 160.7108 + 390.67050284 * k - 0.0016118 * c * c;
  let sum = -17 * sin(124.7746 - 1.56375588 * k);
  for (const [fresh, full, quarter, a, b, d] of MOON) sum += (kind === 0 ? fresh : kind === 2 ? full : quarter) * e ** Math.abs(a) * sin(a * m + b * mm + d * f);
  for (const [size, from, step] of PLANETS) sum += size * sin(from + step * k);
  if (kind % 2) sum += (kind === 1 ? 1 : -1) * (306 - 38 * e * cos(m) + 26 * cos(mm) - 2 * cos(mm - m) + 2 * cos(mm + m) + 2 * cos(2 * f));
  return toMs(2451550.09766 + 29.530588861 * k + 0.00015437 * c * c + sum / 1e5);
}

const MEAN = [
  [2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057], [2451716.56767, 365241.62603, 0.00325, 0.00888, -0.0003],
  [2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078], [2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032],
];
const WAVES = [
  [485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112], [156, 73.14, 45036.886], [136, 171.52, 22518.443],
  [77, 222.54, 65928.934], [74, 296.72, 3034.906], [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226],
  [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417], [18, 155.12, 67555.328], [17, 288.79, 4562.452], [16, 198.04, 62894.029],
  [14, 199.76, 31436.921], [12, 95.39, 14577.848], [12, 287.11, 31931.756], [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074],
];
function turnAt(year: number, i: number): number {
  const y = (year - 2000) / 1000;
  const mean = MEAN[i].reduce((a, x, n) => a + x * y ** n, 0);
  const c = (mean - 2451545) / 36525;
  const w = 35999.373 * c - 2.47;
  return toMs(mean + (WAVES.reduce((a, [size, from, step]) => a + size * cos(from + step * c), 0) / 1e5) / (1 + 0.0334 * cos(w) + 0.0007 * cos(2 * w)));
}

/** Всё, что случится на небе с дня from по день to включительно, по порядку */
export function skyOf(from: number, to: number, tz: string): Sky[] {
  const all: [number, Sky["what"]][] = [];
  // День 10962 — новолуние 6 января 2000 года. Запас в месяц: настоящая фаза отходит от средней, а пояс сдвигает день
  for (let q = Math.floor(((from - 10962) / 29.530588861 - 1) * 4); q <= ((to - 10962) / 29.530588861 + 1) * 4; q++) all.push([phaseAt(q / 4), PHASES[((q % 4) + 4) % 4]]);
  for (let y = dayParts(from).y; y <= dayParts(to).y; y++) TURNS.forEach((what, i) => all.push([turnAt(y, i), what]));
  return all.sort((a, b) => a[0] - b[0])
    .map(([at, what]) => { const ms = Math.round(at / 60_000) * 60_000; return { day: localDay(ms, tz), min: localMinutes(ms, tz), what }; })
    .filter((x) => x.day >= from && x.day <= to);
}
