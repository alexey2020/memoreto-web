// Фоновая часть собирается отдельно, одним файлом: адрес /sw.js должен быть постоянным.
// Запускать после сборки страницы: в sw.js записывается список её файлов.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";

const files = [...readdirSync("dist/assets").map((f) => `assets/${f}`), ...readdirSync("public").filter((f) => !f.startsWith("_"))].sort();
const hash = createHash("sha256");
for (const f of ["index.html", ...files]) hash.update(f).update(readFileSync(`dist/${f}`));
const app = { version: hash.digest("hex").slice(0, 16), main: /\/assets\/[^"]+\.js/.exec(readFileSync("dist/index.html", "utf8"))![0], files: files.map((f) => `/${f}`) };

export default defineConfig({
  publicDir: false,
  define: { __APP__: JSON.stringify(app) },
  build: { outDir: "dist", emptyOutDir: false, lib: { entry: "src/sw.ts", formats: ["iife"], name: "sw", fileName: () => "sw.js" } },
});
