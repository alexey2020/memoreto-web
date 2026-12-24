/** Рассвет и закат сверены с таблицами Военно-морской обсерватории США (aa.usno.navy.mil) */
import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it, vi } from "vitest";
import { newCode, withPassword } from "../src/core/crypto";
import { parseDate, parseTime } from "../src/core/schedule";
import { roundSpot, sunOf, sunTime } from "../src/core/sun";

const of = (date: string, lat: number, lon: number, tz: string) => sunOf(parseDate(date)!, { lat, lon }, tz);

describe("рассвет и закат", () => {
  it.each([
    ["2026-12-21", 52.5, 13.4, "Europe/Berlin", "08:15", "15:54"],
    ["2027-06-21", 52.5, 13.4, "Europe/Berlin", "04:43", "21:33"],
    ["2026-12-21", -33.9, 151.2, "Australia/Sydney", "05:41", "20:06"],
    ["2027-03-20", -33.9, 151.2, "Australia/Sydney", "06:58", "19:07"],
    ["2026-12-21", 64.1, -21.9, "Atlantic/Reykjavik", "11:21", "15:30"],
    // Закат после полуночи
    ["2027-06-21", 64.1, -21.9, "Atlantic/Reykjavik", "02:56", "00:02"],
    ["2027-09-23", 21.3, -157.9, "Pacific/Honolulu", "06:21", "18:27"],
    ["2027-03-20", -0.2, -78.5, "America/Guayaquil", "06:18", "18:25"],
    ["2027-03-01", 69.6, 19, "Europe/Oslo", "07:11", "16:44"],
    // Пояс UTC+13 на западной долготе
    ["2027-01-15", -13.8, -171.8, "Pacific/Apia", "06:11", "19:02"],
    // День перевода часов
    ["2026-10-25", 51.5, -0.1, "Europe/London", "06:42", "16:47"],
  ])("%s %s %s: расходится с таблицей не больше чем на минуту", (date, lat, lon, tz, rise, set) => {
    const sun = of(date, lat, lon, tz) as { rise: number; set: number };
    expect(Math.abs(sun.rise - parseTime(rise)!)).toBeLessThanOrEqual(1);
    expect(Math.abs(sun.set - parseTime(set)!)).toBeLessThanOrEqual(1);
  });
  it("за полярным кругом и на самом полюсе", () => {
    expect(of("2026-12-21", 69.6, 19, "Europe/Oslo")).toBe("polarNight");
    expect(of("2027-06-21", 69.6, 19, "Europe/Oslo")).toBe("polarDay");
    expect(of("2026-12-21", -90, 0, "UTC")).toBe("polarDay");
    expect(of("2026-12-21", 90, 0, "UTC")).toBe("polarNight");
  });
  it("место округлено, время без нуля впереди", () => {
    expect(roundSpot(52.51627, 13.37771)).toEqual({ lat: 52.5, lon: 13.4 });
    expect([sunTime(509), sunTime(997), sunTime(2)]).toEqual(["8:29", "16:37", "0:02"]);
  });
});

describe("место", () => {
  const spot = { lat: 52.5, lon: 13.4 };
  const tab = async () => {
    vi.resetModules();
    const store = await import("../src/core/store");
    await store.start();
    return store;
  };
  const off = { on: false, seq: 0, at: 0, made: 0, times: "" };
  it("лежит в общих настройках зашифрованным, переживает перезагрузку, смену кода и блокировку; в копию не попадает; выключили — забыто", async () => {
    vi.stubGlobal("indexedDB", new IDBFactory());
    vi.stubGlobal("isSecureContext", true);
    const a = await tab();
    expect(a.getSnapshot().spot).toBeNull();
    await a.setSpot(spot);
    expect(a.getSnapshot().spot).toEqual(spot);
    // В общих настройках, а не только на этом устройстве
    expect(await a.getLocal("spot")).toBeUndefined();
    // Само поле, а не число: в копии есть время, и «52.5» бывает в нём случайно
    expect(await a.makeBackup()).not.toMatch(/"spot"|"lat"|"lon"/);
    await a.switchCode(await withPassword(newCode(), "длинный пароль"), off);
    const b = await tab();
    expect(b.getSnapshot().spot).toEqual(spot);
    await b.lock();
    const c = await tab();
    expect(c.getSnapshot().spot).toBeNull();
    await c.unlock("длинный пароль");
    const d = await tab();
    expect(d.getSnapshot().spot).toEqual(spot);
    await d.restoreBackup(d.readBackup(await d.makeBackup()));
    expect((await tab()).getSnapshot().spot).toEqual(spot);
    await d.setSpot(null);
    expect(await d.getLocal("spot")).toBeUndefined();
    expect((await tab()).getSnapshot().spot).toBeNull();
  }, 20_000);
});
