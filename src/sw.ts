/// <reference lib="webworker" />
/** Фоновая часть: открывает страницу без сети и показывает напоминания. */
import { ring } from "./core/bell";

declare const self: ServiceWorkerGlobalScope;
/** Подставляет vite.sw.config.ts: отпечаток сборки и все файлы, без которых страница не откроется */
declare const __APP__: { version: string; main: string; files: string[] };
const CACHE = `app-${__APP__.version}`;

// Версия сохраняется целиком или никак: оборвалась связь — работает прежняя
self.addEventListener("install", (e) => e.waitUntil((async () => {
  const page = await fetch("/", { cache: "no-cache" });
  if (!page.ok || !(await page.clone().text()).includes(__APP__.main)) throw new Error("страница ещё от другой версии");
  const cache = await caches.open(CACHE);
  await cache.addAll(__APP__.files);
  await cache.put("/", page);
  // До 13.12.2026 страница не умела включать новую версию сама
  if ((await caches.keys()).some((k) => k.startsWith("shell-"))) await self.skipWaiting();
})()));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
// Когда включить новую версию, решает страница: update.ts
self.addEventListener("message", (e) => { if (e.data === "activate") void self.skipWaiting(); });

// Сначала сохранённое, сеть не ждём: на плохой связи она может молчать минутами
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname !== "/" && !__APP__.files.includes(url.pathname)) return;
  e.respondWith(caches.open(CACHE).then((c) => c.match(url.pathname)).then((hit) => hit ?? fetch(e.request)));
});

self.addEventListener("push", (e) => e.waitUntil(ring(self.registration)));
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const to = e.notification.data as string;
  e.waitUntil((async () => {
    const [page] = await self.clients.matchAll({ type: "window" });
    if (!page) return void (await self.clients.openWindow(to));
    page.postMessage({ go: to.slice(1) });
    await page.focus();
  })());
});
