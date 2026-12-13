import { IDBFactory } from "fake-indexeddb";
import { expect, it, vi } from "vitest";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "my.memoreto.me" });
vi.stubGlobal("BroadcastChannel", undefined);

const later = { type: "once", backlog: true } as const;
const today = { type: "once", date: "2026-12-13", allDay: true } as const;

async function device() {
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  const store = await import("../src/core/store");
  const act = await import("../src/core/actions");
  await store.start();
  const tasks = () => store.getSnapshot().tasks;
  const list = (backlog: boolean) => tasks().filter((x) => !!x.rule.backlog === backlog);
  return { store, act, list, names: (backlog = true) => list(backlog).map((x) => x.title).join(" "), get: (title: string) => tasks().find((x) => x.title === title)! };
}

it("новые дела встают в начало бэклога, несколько сразу — в написанном порядке", async () => {
  const { act, list, names, get } = await device();
  await act.addTask("а", later);
  await act.addTask("б", later);
  expect(names()).toBe("б а");
  act.moveTask(list(true), get("а").id, 0);
  await vi.waitFor(() => expect(names()).toBe("а б"));
  await act.addTasks(["в", "г", "д"].map((title) => ({ title, rule: later })));
  expect(names()).toBe("в г д а б");
});

it("перенос: в бэклог — наверх, из бэклога — на место по времени создания, отмена возвращает", async () => {
  const { store, act, names, get } = await device();
  await act.addTask("день1", today);
  await act.addTask("мысль1", later);
  await act.addTask("мысль2", later);
  await new Promise((r) => setTimeout(r, 5));
  await act.addTask("день2", today);
  expect(names(false)).toBe("день1 день2");
  await act.schedule(get("день1"), later);
  expect(names()).toBe("день1 мысль2 мысль1");
  store.getSnapshot().notice!.undo!();
  await vi.waitFor(() => expect(names(false)).toBe("день1 день2"));
  await act.schedule(get("мысль2"), today);
  expect(names(false)).toBe("день1 мысль2 день2");
  // Уже в бэклоге — остаётся на месте
  await act.addTask("мысль3", later);
  await act.schedule(get("мысль1"), later);
  expect(names()).toBe("мысль3 мысль1");
});

it("с кольца: последнее сказанное выше всех", async () => {
  const { store, act, names } = await device();
  const ring = await import("../src/core/ring");
  const mail = await import("../src/core/mail");
  const { RING_ID } = await import("../src/core/types");
  const keys = await mail.newMailKeys();
  await store.write([[RING_ID, { k: "ring", link: "x", notify: false, ...keys }]]);
  await act.addTask("старое", later);
  const said = async (title: string, at: number) => { const id = act.newId(); return { id, at, blob: await mail.sealMail(keys.pub, id, title) }; };
  await ring.takeMail([await said("второе", 2), await said("первое", 1)]);
  expect(names()).toBe("Второе Первое старое");
});

it("в соседнюю колонку: дело встаёт туда, куда положили, отмена возвращает", async () => {
  const { store, act, list, names, get } = await device();
  const week = { type: "once", date: "2026-12-07", week: true } as const;
  await act.addTasks(["а", "б", "в"].map((title) => ({ title, rule: today })));
  await act.addTasks([{ title: "н", rule: week }, { title: "п", rule: { ...today, allDay: undefined, times: ["15:00"] } }]);
  const day = () => list(false).filter((x) => !x.rule.week && x.rule.allDay);
  const line = () => day().map((x) => x.title).join("");
  for (const [to, want] of [[0, "набв"], [1, "анбв"], [2, "абнв"], [3, "абвн"]] as const) {
    await act.schedule(get("н"), act.onDay(get("н").rule, 20800), { list: day(), to });
    expect(line()).toBe(want);
    store.getSnapshot().notice!.undo!();
    await vi.waitFor(() => expect(line()).toBe("абв"));
  }
  // В пустой список и с потерей времени
  await act.schedule(get("п"), week, { list: [], to: 0 });
  expect(get("п").rule).toEqual(week);
  expect(names()).toBe("");
});
