/** Фазы Луны, равноденствия и солнцестояния сверены с таблицами Военно-морской обсерватории США (aa.usno.navy.mil), время UTC */
import { describe, expect, it } from "vitest";
import { dayNum, fmtDay, fmtMinutes, parseDate, parseTime } from "../src/core/schedule";
import { skyOf } from "../src/core/sky";

const TABLE: Record<number, string> = {
  2020: `01-03 04:45 first, 01-10 19:21 full, 01-17 12:58 last, 01-24 21:42 new, 02-02 01:42 first, 02-09 07:33 full
    02-15 22:17 last, 02-23 15:32 new, 03-02 19:57 first, 03-09 17:48 full, 03-16 09:34 last, 03-20 03:50 march
    03-24 09:28 new, 04-01 10:21 first, 04-08 02:35 full, 04-14 22:56 last, 04-23 02:26 new, 04-30 20:38 first
    05-07 10:45 full, 05-14 14:03 last, 05-22 17:39 new, 05-30 03:30 first, 06-05 19:12 full, 06-13 06:24 last
    06-20 21:44 june, 06-21 06:41 new, 06-28 08:16 first, 07-05 04:44 full, 07-12 23:29 last, 07-20 17:33 new
    07-27 12:32 first, 08-03 15:59 full, 08-11 16:45 last, 08-19 02:42 new, 08-25 17:58 first, 09-02 05:22 full
    09-10 09:26 last, 09-17 11:00 new, 09-22 13:31 september, 09-24 01:55 first, 10-01 21:05 full, 10-10 00:39 last
    10-16 19:31 new, 10-23 13:23 first, 10-31 14:49 full, 11-08 13:46 last, 11-15 05:07 new, 11-22 04:45 first
    11-30 09:30 full, 12-08 00:36 last, 12-14 16:16 new, 12-21 10:02 december, 12-21 23:41 first, 12-30 03:28 full`,
  2026: `01-03 10:03 full, 01-10 15:48 last, 01-18 19:52 new, 01-26 04:47 first, 02-01 22:09 full, 02-09 12:43 last
    02-17 12:01 new, 02-24 12:27 first, 03-03 11:38 full, 03-11 09:38 last, 03-19 01:23 new, 03-20 14:46 march
    03-25 19:18 first, 04-02 02:12 full, 04-10 04:51 last, 04-17 11:52 new, 04-24 02:32 first, 05-01 17:23 full
    05-09 21:10 last, 05-16 20:01 new, 05-23 11:11 first, 05-31 08:45 full, 06-08 10:00 last, 06-15 02:54 new
    06-21 08:24 june, 06-21 21:55 first, 06-29 23:56 full, 07-07 19:29 last, 07-14 09:43 new, 07-21 11:05 first
    07-29 14:36 full, 08-06 02:21 last, 08-12 17:37 new, 08-20 02:46 first, 08-28 04:18 full, 09-04 07:51 last
    09-11 03:27 new, 09-18 20:44 first, 09-23 00:05 september, 09-26 16:49 full, 10-03 13:25 last, 10-10 15:50 new
    10-18 16:12 first, 10-26 04:12 full, 11-01 20:28 last, 11-09 07:02 new, 11-17 11:48 first, 11-24 14:53 full
    12-01 06:08 last, 12-09 00:52 new, 12-17 05:42 first, 12-21 20:50 december, 12-24 01:28 full, 12-30 18:59 last`,
  2027: `01-07 20:24 new, 01-15 20:34 first, 01-22 12:17 full, 01-29 10:55 last, 02-06 15:56 new, 02-14 07:58 first
    02-20 23:23 full, 02-28 05:16 last, 03-08 09:29 new, 03-15 16:25 first, 03-20 20:25 march, 03-22 10:44 full
    03-30 00:54 last, 04-06 23:51 new, 04-13 22:56 first, 04-20 22:27 full, 04-28 20:18 last, 05-06 10:58 new
    05-13 04:44 first, 05-20 10:59 full, 05-28 13:58 last, 06-04 19:40 new, 06-11 10:56 first, 06-19 00:44 full
    06-21 14:11 june, 06-27 04:54 last, 07-04 03:02 new, 07-10 18:39 first, 07-18 15:45 full, 07-26 16:55 last
    08-02 10:05 new, 08-09 04:54 first, 08-17 07:29 full, 08-25 02:27 last, 08-31 17:41 new, 09-07 18:31 first
    09-15 23:03 full, 09-23 06:02 september, 09-23 10:20 last, 09-30 02:36 new, 10-07 11:47 first, 10-15 13:47 full
    10-22 17:29 last, 10-29 13:36 new, 11-06 08:00 first, 11-14 03:26 full, 11-21 00:48 last, 11-28 03:24 new
    12-06 05:22 first, 12-13 16:09 full, 12-20 09:11 last, 12-22 02:42 december, 12-27 20:12 new`,
  2031: `01-08 18:26 full, 01-16 12:47 last, 01-23 04:31 new, 01-30 07:43 first, 02-07 12:46 full, 02-14 22:50 last
    02-21 15:49 new, 03-01 04:02 first, 03-09 04:29 full, 03-16 06:36 last, 03-20 19:41 march, 03-23 03:49 new
    03-31 00:32 first, 04-07 17:21 full, 04-14 12:58 last, 04-21 16:57 new, 04-29 19:19 first, 05-07 03:40 full
    05-13 19:07 last, 05-21 07:17 new, 05-29 11:19 first, 06-05 11:58 full, 06-12 02:20 last, 06-19 22:24 new
    06-21 13:17 june, 06-28 00:19 first, 07-04 19:01 full, 07-11 11:50 last, 07-19 13:40 new, 07-27 10:35 first
    08-03 01:45 full, 08-10 00:23 last, 08-18 04:32 new, 08-25 18:39 first, 09-01 09:20 full, 09-08 16:14 last
    09-16 18:47 new, 09-23 05:15 september, 09-24 01:20 first, 09-30 18:58 full, 10-08 10:50 last, 10-16 08:21 new
    10-23 07:36 first, 10-30 07:32 full, 11-07 07:02 last, 11-14 21:09 new, 11-21 14:45 first, 11-28 23:18 full
    12-07 03:19 last, 12-14 09:06 new, 12-21 00:00 first, 12-22 01:55 december, 12-28 17:33 full`,
};

describe("небо", () => {
  it.each(Object.keys(TABLE).map(Number))("%i год: те же события в том же порядке, расхождение не больше минуты", (year) => {
    const table = TABLE[year].split(/[,\n]\s*/).map((x) => x.split(" "));
    const own = skyOf(dayNum(year, 1, 1), dayNum(year, 12, 31), "UTC");
    expect(own.map((x) => x.what)).toEqual(table.map((x) => x[2]));
    own.forEach((x, i) => {
      const at = parseDate(`${year}-${table[i][0]}`)! * 1440 + parseTime(table[i][1])!;
      expect(Math.abs(x.day * 1440 + x.min - at), table[i].join(" ")).toBeLessThanOrEqual(1);
    });
  });
  it("день и время — в поясе человека, края включены", () => {
    const show = (from: string, to: string, tz: string) => skyOf(parseDate(from)!, parseDate(to)!, tz).map((x) => `${fmtDay(x.day)} ${fmtMinutes(x.min)} ${x.what}`);
    expect(show("2026-12-21", "2026-12-24", "Europe/Luxembourg")).toEqual(["2026-12-21 21:50 december", "2026-12-24 02:28 full"]);
    expect(show("2026-12-21", "2026-12-24", "America/New_York")).toEqual(["2026-12-21 15:50 december", "2026-12-23 20:28 full"]);
    expect(show("2026-12-22", "2026-12-23", "Europe/Luxembourg")).toEqual([]);
  });
  it("за каждый день находится ровно то же, что за год сразу", () => {
    const [a, b] = [dayNum(2027, 1, 1), dayNum(2027, 12, 31)];
    expect(Array.from({ length: b - a + 1 }, (_, i) => skyOf(a + i, a + i, "Asia/Tokyo")).flat()).toEqual(skyOf(a, b, "Asia/Tokyo"));
  });
});
