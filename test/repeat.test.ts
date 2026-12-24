/** Сменили повтор в карточке — дело остаётся на том дне, где открыто */
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, expect, it, vi } from "vitest";
import type { Repeat } from "../src/core/actions";
import type { Rule } from "../src/core/schedule";
import type { Data, Task } from "../src/core/types";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "localhost" });
vi.stubGlobal("BroadcastChannel", undefined);

let store: typeof import("../src/core/store");
let act: typeof import("../src/core/actions");
let days: typeof import("../src/core/day");
let sch: typeof import("../src/core/schedule");
const A = "a".repeat(32);
const KINDS: Repeat[] = ["once", "daily", "days", "weekly", "monthly", "yearly"];

beforeEach(async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-20T11:00Z"), toFake: ["Date"] });
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  [store, act, days, sch] = [await import("../src/core/store"), await import("../src/core/actions"), await import("../src/core/day"), await import("../src/core/schedule")];
  await store.start();
});

const D = (s: string) => sch.parseDate(s)!;
const put = (rule: Rule, created: number, more: Partial<Task> = {}) =>
  store.write([[A, { k: "task", title: "x", rule, est: null, created, ...more } as Data]]);
const lines = (day: number) => {
  const s = store.getSnapshot();
  const v = days.buildDay(s.tasks, s.marks, day, act.nowParts().day, store.TZ);
  return [...v.events, ...v.allDay, ...v.timed];
};
const rule = () => store.getSnapshot().tasks[0].rule;

it("дело остаётся на своём дне при любом повторе и при возврате к «Не повторять»", async () => {
  const today = act.nowParts().day;
  for (const date of [today - 60, today - 1, today, today + 3])
    for (const born of [Math.min(date, today), today])
      for (const slots of [{ allDay: true }, { times: ["09:00"] }])
        for (const carry of [false, true])
          for (const kind of KINDS) {
            const name = [sch.fmtDay(date), sch.fmtDay(born), JSON.stringify(slots), carry, kind].join(" ");
            await put({ type: "once", date: sch.fmtDay(date), ...slots, ...(carry && { carry }) } as Rule, Math.min(Date.now(), sch.localToUtc(born, 12 * 60, store.TZ)));
            // Просроченное «до отметки» стоит на сегодня
            const open = carry ? Math.max(date, today) : date;
            await act.setRepeat(lines(open)[0], kind);
            expect(lines(open).length, name).toBeGreaterThan(0);
            await act.setRepeat(lines(open)[0], "once");
            expect(lines(open).length, name + " → once").toBe(1);
          }
});

it("«раз в N дней» и «каждый год» считаются от дня дела, а не от сегодня", async () => {
  await put({ type: "once", date: "2026-12-19", allDay: true }, Date.parse("2026-12-18T10:00Z"));
  await act.setRepeat(lines(D("2026-12-19"))[0], "days");
  expect(rule()).toMatchObject({ every: 2, start: "2026-12-19" });
  expect([D("2026-12-20"), D("2026-12-21")].map((d) => lines(d).length)).toEqual([0, 1]);
  await act.setRepeat(lines(D("2026-12-19"))[0], "yearly");
  expect(rule().date).toBe("2026-12-19");
});

it("записанное задним числом сохраняет место в списке, остальные — дату записи", async () => {
  const at = Date.parse("2026-12-20T10:00Z");
  await put({ type: "once", date: "2026-12-19", allDay: true }, at);
  await act.setRepeat(lines(D("2026-12-19"))[0], "weekly");
  expect(store.getSnapshot().tasks[0]).toMatchObject({ pos: at, created: sch.localToUtc(D("2026-12-19"), 0, store.TZ) });
  await put({ type: "once", date: "2026-12-20", allDay: true }, at);
  await act.setRepeat(lines(D("2026-12-20"))[0], "weekly");
  expect(store.getSnapshot().tasks[0].created).toBe(at);
});

it("перенесённый раз становится разовым на том дне, куда его перенесли", async () => {
  await put({ type: "weekly", days: [5], allDay: true }, Date.parse("2026-12-01T10:00Z"), { moved: { "2026-12-18": "2026-12-20" } });
  await act.setRepeat(lines(D("2026-12-20"))[0], "once");
  expect(rule()).toMatchObject({ type: "once", date: "2026-12-20" });
});
