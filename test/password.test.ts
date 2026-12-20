/** Пароль — часть кода: без него ключи прежние, с ним — другие */
import { expect, it } from "vitest";
import { authToken, codeOf, dataKey, newCode, open, seal, withPassword } from "../src/core/crypto";

it("без пароля секрет — сам код; с паролем ключи и пропуск другие, а код тот же", async () => {
  const code = newCode();
  expect(await withPassword(code, "")).toBe(code);
  const a = await withPassword(code, "длинный пароль");
  expect(a).toBe(await withPassword(code, "длинный пароль"));
  expect(a).not.toBe(await withPassword(code, "длинный пароль!"));
  expect(a).not.toBe(await withPassword(newCode(), "длинный пароль"));
  expect(codeOf(a)).toBe(code);
  expect(await authToken(a)).not.toBe(await authToken(code));
  const blob = await seal(await dataKey(a), "x", 1, { k: "note", text: "т", created: 1 });
  await expect(open(await dataKey(code), "x", 1, blob)).rejects.toThrow();
  await expect(open(await dataKey(await withPassword(code, "другой пароль")), "x", 1, blob)).rejects.toThrow();
  expect(await open(await dataKey(a), "x", 1, blob)).toEqual({ k: "note", text: "т", created: 1 });
});
