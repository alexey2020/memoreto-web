/**
 * Новая версия на данных прежних: то, что сейчас у людей (live), и то, что на тестовой (test).
 * Их код кладёт в old-versions/ scripts/old-versions.sh при выкладке; без него проверяется сама нынешняя версия.
 */
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { IDBFactory } from "fake-indexeddb";
import { expect, it, vi } from "vitest";
import type { Data } from "../src/core/types";
import { everything } from "./everything";

vi.stubGlobal("isSecureContext", true);
vi.stubGlobal("location", { hostname: "my.memoreto.me" });
vi.stubGlobal("BroadcastChannel", undefined);
type App = { store: typeof import("../src/core/store"); act: typeof import("../src/core/actions") };
const load = async (dir: string): Promise<App> => ({ store: await import(/* @vite-ignore */ `${dir}/src/core/store.ts`), act: await import(/* @vite-ignore */ `${dir}/src/core/actions.ts`) });
const here = resolve(".");
const olds = existsSync("old-versions") ? readdirSync("old-versions").map((v) => [v, resolve("old-versions", v)]) : [["нынешняя", here]];

it.each(olds)("данные версии «%s» открываются целиком, и она открывает новые", async (_, dir) => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  const ids = everything.map(([id]) => id);
  const old = await load(dir);
  await old.store.start();
  await old.store.write(structuredClone(everything));
  const backup = await old.store.makeBackup();

  const now = await load(here);
  await now.store.start();
  const s = () => now.store.getSnapshot();
  expect(s().status).toBe("ready");
  expect(now.store.before(ids)).toEqual(everything);

  // Список любого дня строится, карточка дела находит своё время
  const { buildDay, nextLine } = await import("../src/core/day");
  const today = now.act.nowParts().day;
  for (let d = today - 40; d < today + 400; d++) buildDay(s().tasks, s().marks, d, today, now.act.TZ);
  for (const x of s().tasks) nextLine(x, s().marks, today, 600);

  // Вернулись на прежнюю версию: правка новой видна, остальное не тронуто
  await now.act.editTask(s().tasks.find((x) => x.id === ids[0])!, { title: "Правка" });
  await old.store.start();
  const edited = everything.map(([id, d], i): [string, Data] => [id, i ? d : ({ ...d, title: "Правка" } as Data)]);
  expect(old.store.getSnapshot().status).toBe("ready");
  expect(old.store.before(ids)).toEqual(edited);
  await old.act.editTask(old.store.getSnapshot().tasks.find((x) => x.id === ids[0])!, { title: "Правка" });
  await now.store.start();
  expect(now.store.before(ids)).toEqual(edited);

  // Резервная копия прежней версии восстанавливается вся, кроме кольца и подсказки для пароля
  const read = now.store.readBackup(backup);
  expect([read.later, read.broken]).toEqual([[], []]);
  await now.store.restoreBackup(read);
  const kept = everything.filter(([, d]) => d.k !== "ring").map(([id, d]): [string, Data] => [id, d.k === "set" ? { ...d, hint: undefined } : d]);
  expect(now.store.before(kept.map(([id]) => id))).toEqual(kept);
});
