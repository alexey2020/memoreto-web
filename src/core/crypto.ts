/**
 * Шифрование на устройстве. Формат один для браузера, iOS и Android — менять только вместе с VERSION.
 *
 * Код доступа: 28 знаков (Crockford base32) — 27 случайных (135 бит) и контрольный.
 * Букв I, L, O и U в нём нет; введённые O, I и L читаем как 0 и 1 — так велит стандарт.
 * Из кода через HKDF-SHA-256 (соль "memoreto/v1") выводятся независимые ключи:
 *   info "enc"  — AES-256-GCM, шифрует записи; устройство не покидает;
 *   info "auth" — пропуск на сервер синхронизации; по нему ключ "enc" не вычислить.
 *
 * Пароль (по желанию) — часть кода: секрет = код + "." + PBKDF2-SHA-256(пароль, соль — код, PASSWORD_ROUNDS) в hex.
 * Из секрета ключи выводятся так же, как из кода, поэтому без пароля сервер не пустит, а записи не открыть.
 * Сервер пароля не видит и подобрать его не может: кода у него нет.
 *
 * Подсказка для пароля лежит в отдельном хранилище: его ключи выводятся так же, но из кода + ".hint". Кто знает код, её прочитает,
 * остальное — нет. Подключиться по коду без пароля к этому хранилищу нельзя: у него другой пропуск.
 *
 * Запись: iv (12 байт) + шифротекст с меткой. К метке привязаны номер записи и её версия,
 * поэтому подменить одну запись другой или старую версию выдать за новую незаметно нельзя.
 * Текст дополняется пробелами до кратного PAD: по размеру не угадать длину названия.
 */
export const VERSION = 1;
const PAD = 256;
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LEN = 28;
const enc = new TextEncoder();
const dec = new TextDecoder();
type Bytes = Uint8Array<ArrayBuffer>;

/** Нечётные веса: ошибка в любом одном знаке меняет контрольный */
const checkChar = (body: string) => ALPHABET[[...body].reduce((a, c, i) => a + ALPHABET.indexOf(c) * (2 * i + 1), 0) % 32];

export function newCode(): string {
  const body = [...crypto.getRandomValues(new Uint8Array(CODE_LEN - 1))].map((b) => ALPHABET[b & 31]).join("");
  return body + checkChar(body);
}

export const formatCode = (code: string) => code.match(/.{1,4}/g)!.join("-");

/** Медленно нарочно: каждая попытка подобрать пароль стоит около секунды */
const PASSWORD_ROUNDS = 600_000;
export const MIN_PASSWORD = 8;

/** Код и пароль → секрет, из которого выводятся ключи. Без пароля секрет — сам код */
export async function withPassword(code: string, password: string): Promise<string> {
  if (!password) return code;
  const base = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(`memoreto/password/v1|${code}`), iterations: PASSWORD_ROUNDS }, base, 256);
  return `${code}.${[...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
/** Сам код, без части от пароля */
export const codeOf = (secret: string) => secret.split(".")[0];

/** Секрет хранилища, где лежит только подсказка для пароля */
export const hintSecret = (code: string) => `${code}.hint`;
export const MAX_HINT = 200;

/** Введённый человеком код → 28 знаков, или null, если в нём ошибка */
export function readCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[\s\-–—]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  if (s.length !== CODE_LEN || [...s].some((c) => !ALPHABET.includes(c))) return null;
  return checkChar(s.slice(0, -1)) === s.at(-1) ? s : null;
}

export async function dataKey(code: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(code), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: enc.encode(`memoreto/v${VERSION}`), info: enc.encode("enc") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Пропуск на сервер: 64 шестнадцатеричных знака */
export async function authToken(code: string): Promise<string> {
  const base = await crypto.subtle.importKey("raw", enc.encode(code), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: enc.encode(`memoreto/v${VERSION}`), info: enc.encode("auth") }, base, 256);
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const aad = (id: string, rev: number) => enc.encode(`${VERSION}|${id}|${rev}`);

export async function seal(key: CryptoKey, id: string, rev: number, data: unknown): Promise<Bytes> {
  const raw = enc.encode(JSON.stringify(data));
  const plain = new Uint8Array(Math.ceil(raw.length / PAD) * PAD).fill(32);
  plain.set(raw);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(id, rev) }, key, plain));
  const out = new Uint8Array(iv.length + ct.length);
  out.set(iv);
  out.set(ct, iv.length);
  return out;
}

/** Бросает ошибку, если ключ не тот или запись изменена */
export async function open<T>(key: CryptoKey, id: string, rev: number, blob: Bytes): Promise<T> {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: blob.slice(0, 12), additionalData: aad(id, rev) }, key, blob.slice(12));
  return JSON.parse(dec.decode(plain)) as T;
}

export const newId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
export const toBase64 = (b: Bytes) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(""));
export const fromBase64 = (s: string): Bytes => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
