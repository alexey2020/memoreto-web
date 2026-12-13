// Сравнить свою сборку с тем, что сейчас отдаёт сайт: npm ci && npm run verify
// Совпадение значит, что вам сейчас отдали страницу из этого кода. Другому человеку или в другой раз сервер мог бы отдать другую.
import { readdirSync, readFileSync } from "node:fs";

const site = process.argv[2] ?? "https://my.memoreto.me";
const files = readdirSync("dist", { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name !== "_headers")
  .map((f) => `${f.parentPath}/${f.name}`.replaceAll("\\", "/").replace(/^dist/, "")).sort();
let bad = 0;
for (const f of files) {
  const res = await fetch(site + (f === "/index.html" ? "/" : f), { cache: "no-store" });
  const same = res.ok && Buffer.from(await res.arrayBuffer()).equals(readFileSync(`dist${f}`));
  if (!same) bad++;
  console.log(`${same ? "совпадает " : "ОТЛИЧАЕТСЯ"}  ${f}`);
}
console.log(bad ? `\nОтличается файлов: ${bad}. Возможно, на сайте уже другая версия: обновите код и повторите.` : "\nСайт отдал ровно то, что собрано из этого кода.");
process.exitCode = bad ? 1 : 0;
