import { describe, expect, it } from "vitest";
import { dataKey, formatCode, fromBase64, newCode, newId, open, readCode, seal, toBase64 } from "../src/core/crypto";

describe("код доступа", () => {
  it("читается в любом виде, опечатка ловится", () => {
    for (let i = 0; i < 50; i++) {
      const code = newCode();
      expect(code).toMatch(/^[2-9A-HJKMNP-TV-Z]{28}$/);
      expect(code).toHaveLength(28);
      expect(readCode(` ${formatCode(code).toLowerCase()} `)).toBe(code);
      const at = i % 28;
      const wrong = code[at] === "7" ? "8" : "7";
      expect(readCode(code.slice(0, at) + wrong + code.slice(at + 1))).toBeNull();
    }
    expect(readCode("ABCD")).toBeNull();
    expect(readCode("O".repeat(28))).toBe("0".repeat(28));
  });
});

describe("шифрование записей", () => {
  it("открывается своим ключом; чужой ключ, другая запись, версия и правка — ошибка", async () => {
    const code = newCode();
    const key = await dataKey(code);
    const id = newId();
    const blob = await seal(key, id, 3, { title: "Позвонить в банк" });
    expect(await open(await dataKey(code), id, 3, blob)).toEqual({ title: "Позвонить в банк" });
    await expect(open(await dataKey(newCode()), id, 3, blob)).rejects.toThrow();
    await expect(open(key, newId(), 3, blob)).rejects.toThrow();
    await expect(open(key, id, 4, blob)).rejects.toThrow();
    const bad = blob.slice();
    bad[40] ^= 1;
    await expect(open(key, id, 3, bad)).rejects.toThrow();
  });
  it("размер не выдаёт длину названия, а одинаковый текст шифруется по-разному", async () => {
    const key = await dataKey(newCode());
    const a = await seal(key, "a", 1, { title: "Я" });
    const b = await seal(key, "a", 1, { title: "Я" });
    const c = await seal(key, "a", 1, { title: "Купить билеты на поезд" });
    expect(a.length).toBe(c.length);
    expect(toBase64(a)).not.toBe(toBase64(b));
    expect(fromBase64(toBase64(a))).toEqual(a);
  });
  it("формат не меняется: эталон для других платформ", async () => {
    // Запись, сделанная версией 1. Если тест упал — старые данные больше не откроются.
    const key = await dataKey("0".repeat(28));
    const iv = new Uint8Array(12);
    const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode("1|x|1") }, key, new TextEncoder().encode('"ok"'));
    const blob = new Uint8Array([...iv, ...new Uint8Array(ct)]);
    expect(await open(key, "x", 1, blob)).toBe("ok");
    expect(toBase64(blob)).toMatchInlineSnapshot(`"AAAAAAAAAAAAAAAACMc4e5O0Nqjgdpo7olCwnzvjsiQ="`);
  });
});
