/**
 * Web Push без содержимого: сигнал только будит устройство, текст оно находит и расшифровывает само.
 * Подпись VAPID (RFC 8292) доказывает службе доставки, что сигнал от нас.
 */
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const json = (x: unknown) => b64(new TextEncoder().encode(JSON.stringify(x)));

/** Открытый ключ для подписки: 04 || x || y */
export function publicKey(jwk: string): string {
  const k = JSON.parse(jwk) as JsonWebKey;
  return b64(new Uint8Array([4, ...unb64(k.x!), ...unb64(k.y!)]));
}

/** Куда разрешено слать сигналы: только службы доставки браузеров, иначе сервером можно было бы стучаться куда угодно */
const SERVICES = [/^fcm\.googleapis\.com$/, /\.push\.apple\.com$/, /\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/];
export function allowedEndpoint(address: unknown, dev?: string): address is string {
  if (typeof address !== "string" || address.length > 1000) return false;
  try {
    const u = new URL(address);
    if (dev && u.origin === dev) return true;
    return u.protocol === "https:" && !u.port && SERVICES.some((s) => s.test(u.hostname));
  } catch {
    return false;
  }
}

export async function wake(endpoint: string, jwk: string, now = Date.now()): Promise<number> {
  const key = await crypto.subtle.importKey("jwk", JSON.parse(jwk) as JsonWebKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const body = `${json({ typ: "JWT", alg: "ES256" })}.${json({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: "https://memoreto.me" })}`;
  const sign = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(body)));
  const res = await fetch(endpoint, {
    method: "POST",
    redirect: "manual",
    // Телефон без сети получит сигнал, если появится в течение 4 часов. Topic — новый сигнал заменяет недоставленный:
    // содержимого в них нет, и пачка одинаковых ни к чему
    headers: { Authorization: `vapid t=${body}.${b64(sign)}, k=${publicKey(jwk)}`, TTL: "14400", Urgency: "high", Topic: "memoreto" },
  });
  return res.status;
}
