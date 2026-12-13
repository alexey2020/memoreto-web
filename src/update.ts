/**
 * Новая версия скачивается в фоне целиком (sw.ts) и ждёт. Включаем её, когда человек ничего не делает:
 * приложение с иконки iPhone и вкладки на ноутбуке могут неделями не перезагружаться сами.
 */
const QUIET = 10_000;
const HOUR = 3_600_000;
/** Открытая карточка, форма, вопрос, показанный код или начатый текст — перезагрузка всё это закрыла бы */
const busy = () => {
  const a = document.activeElement;
  return !!document.querySelector(".card, form.restore, .code, [data-busy]")
    || [...document.querySelectorAll<HTMLInputElement>(".add input, .add textarea")].some((i) => i.value)
    || !!a?.matches("textarea, select, input:not([type=checkbox], [type=file])") && !document.hidden;
};

export function watchUpdates() {
  const sw = navigator.serviceWorker;
  let touched = -QUIET;
  let checked = Date.now();
  let reload = false;
  // Самая первая установка: страница и так свежая
  let first = !sw.controller;
  for (const e of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(e, () => (touched = performance.now()), { passive: true, capture: true });

  void sw.register("/sw.js").then((reg) => {
    const apply = () => {
      if (!(reload || reg.waiting) || busy() || (!document.hidden && performance.now() - touched < QUIET)) return;
      if (reload) location.reload();
      else reg.waiting!.postMessage("activate");
    };
    const check = () => {
      checked = Date.now();
      // Нет сети — проверим в другой раз
      void reg.update().catch(() => {});
    };
    reg.addEventListener("updatefound", () => reg.installing?.addEventListener("statechange", apply));
    sw.addEventListener("controllerchange", () => {
      if (first) return void (first = false);
      reload = true;
      apply();
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); apply(); });
    addEventListener("online", check);
    setInterval(() => { if (Date.now() - checked > HOUR) check(); apply(); }, 5000);
    apply();
  }).catch(() => {});
}
