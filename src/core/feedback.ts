/** Обратная связь: черновик живёт, пока открыта страница, картинки уменьшаются и теряют скрытые данные на устройстве */
import { lang } from "./lang";

declare const __BUILT__: number;
export const MAX_LETTER = 3000;
export const MAX_CONTACT = 200;
export const MAX_SHOTS = 5;

/** Можно уйти на другой экран и вернуться — написанное останется */
export const draft = { open: false, text: "", contact: "", shots: [] as string[] };

/** Размер, в котором Telegram ещё показывает картинку чётко; очень длинные снимки он не принимает */
export function fit(w: number, h: number): [number, number] {
  const k = Math.min(1, 2560 / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

/** Перерисовываем картинку: в новой нет ни места съёмки, ни модели телефона */
export async function shrink(file: Blob): Promise<string> {
  const img = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = fit(img.width, img.height);
  if (Math.max(canvas.width, canvas.height) / Math.min(canvas.width, canvas.height) > 19) throw new Error("ratio");
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}

const toBlob = (url: string) => new Blob([Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0))], { type: "image/jpeg" });

export type Sent = "ok" | "noShots" | "fail" | "limit" | "off";

export async function sendLetter(): Promise<Sent> {
  const body = new FormData();
  body.set("text", draft.text.trim());
  body.set("contact", draft.contact.trim());
  body.set("lang", lang);
  body.set("version", String(__BUILT__));
  for (const s of draft.shots) body.append("shot", toBlob(s), "screenshot.jpg");
  try {
    const res = await fetch("/api/feedback", { method: "POST", body, signal: AbortSignal.timeout(90_000) });
    if (res.status === 429) return "limit";
    if (res.status === 503) return "off";
    if (!res.ok) return "fail";
    return ((await res.json()) as { shots?: boolean }).shots ? "ok" : "noShots";
  } catch {
    return "fail";
  }
}
