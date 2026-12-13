import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  // Время версии лежит в коде, а не берётся в момент сборки: иначе у каждого получались бы другие файлы
  define: { __BUILT__: Number(readFileSync("release.txt", "utf8")) },
  build: { outDir: "dist", emptyOutDir: true },
  test: { include: ["test/**/*.test.ts"], setupFiles: ["test/setup.ts"] },
});
