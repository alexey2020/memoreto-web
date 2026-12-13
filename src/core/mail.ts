/**
 * Письмо, которое может прочитать только аккаунт: сервер шифрует открытым ключом, закрытый есть лишь у устройств.
 * Разовая пара ECDH P-256 → HKDF-SHA-256 (info "memoreto/mail/v1") → AES-256-GCM.
 * Формат: разовый открытый ключ (65 байт) + iv (12) + шифротекст; всё в base64. Используют и страница, и worker/space.ts.
 */
const EC = { name: "ECDH", namedCurve: "P-256" };
const PAD = 256;
const text = new TextEncoder();
const b64 = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(""));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export interface MailKeys { pub: string; priv: string }

export async function newMailKeys(): Promise<MailKeys> {
  const pair = (await crypto.subtle.generateKey(EC, true, ["deriveBits"])) as CryptoKeyPair;
  return {
    pub: b64(new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer)),
    priv: b64(new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer)),
  };
}

async function secret(pub: CryptoKey, priv: CryptoKey, salt: Uint8Array<ArrayBuffer>, use: "encrypt" | "decrypt") {
  const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: pub }, priv, 256);
  const base = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: text.encode("memoreto/mail/v1") }, base, { name: "AES-GCM", length: 256 }, false, [use]);
}

/** id привязан к метке: переставить письма местами незаметно нельзя */
export async function sealMail(pub: string, id: string, message: string): Promise<string> {
  const to = await crypto.subtle.importKey("raw", unb64(pub), EC, true, []);
  const once = (await crypto.subtle.generateKey(EC, true, ["deriveBits"])) as CryptoKeyPair;
  const head = new Uint8Array((await crypto.subtle.exportKey("raw", once.publicKey)) as ArrayBuffer);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = text.encode(JSON.stringify(message));
  const plain = new Uint8Array(Math.ceil(raw.length / PAD) * PAD).fill(32);
  plain.set(raw);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: text.encode(id) }, await secret(to, once.privateKey, head, "encrypt"), plain));
  const out = new Uint8Array(head.length + iv.length + ct.length);
  out.set(head);
  out.set(iv, head.length);
  out.set(ct, head.length + iv.length);
  return b64(out);
}

export async function openMail(priv: string, id: string, blob: string): Promise<string> {
  const all = unb64(blob);
  const head = all.slice(0, 65);
  const [mine, from] = await Promise.all([crypto.subtle.importKey("pkcs8", unb64(priv), EC, false, ["deriveBits"]), crypto.subtle.importKey("raw", head, EC, true, [])]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: all.slice(65, 77), additionalData: text.encode(id) }, await secret(from, mine, head, "decrypt"), all.slice(77));
  return JSON.parse(new TextDecoder().decode(plain)) as string;
}
