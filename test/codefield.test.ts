import { describe, expect, it } from "vitest";
import { editCode, TEMPLATE } from "../src/core/codefield";

const CODE = "FKAM-Z2ZW-PNKG-ZE5D-285V-HKE8-EZ9K";
/** Поле с курсором, как в браузере */
function field() {
  let v = "", c = 0;
  const set = (text: string, caret: number, forward = false) => { const r = editCode(v, text, caret, forward); v = r.value; c = r.caret; };
  return {
    type: (s: string) => { for (const x of s) set(v.slice(0, c) + x + v.slice(c), c + 1); },
    paste: (s: string) => set(v.slice(0, c) + s + v.slice(c), c + s.length),
    back: (n = 1) => { while (n--) if (c) set(v.slice(0, c - 1) + v.slice(c), c - 1); },
    del: () => set(v.slice(0, c) + v.slice(c + 1), c, true),
    go: (n: number) => { c = n; },
    get now() { return `${v.slice(0, c)}|${v.slice(c)}`; },
  };
}

describe("поле кода", () => {
  it("заглавные буквы и дефисы появляются сами, курсор переходит через них", () => {
    const f = field();
    f.type("abc"); expect(f.now).toBe("ABC|");
    f.type("d"); expect(f.now).toBe("ABCD-|");
    f.type("2"); expect(f.now).toBe("ABCD-2|");
    f.type("-. "); expect(f.now).toBe("ABCD-2|");
  });
  it("стирание идёт насквозь через дефисы до пустого поля", () => {
    const f = field();
    f.type(CODE.replaceAll("-", "").toLowerCase()); expect(f.now).toBe(`${CODE}|`);
    f.back(27); expect(f.now).toBe("F|");
    f.back(); expect(f.now).toBe("|");
  });
  it("вставка с дефисами, без них, с пробелами и лишним текстом", () => {
    for (const s of [CODE, CODE.replaceAll("-", ""), ` ${CODE.toLowerCase().replaceAll("-", " ")}\n`, CODE.replaceAll("-", "–")]) {
      const f = field();
      f.paste(s); expect(f.now).toBe(`${CODE}|`);
    }
    const f = field();
    f.type("FKAMZ2"); f.paste("ZW-PNKG"); expect(f.now).toBe("FKAM-Z2ZW-PNKG-|");
  });
  it("правка в середине не сбивает курсор и не выталкивает конец", () => {
    const f = field();
    f.paste(CODE);
    f.go(7); f.type("Q"); expect(f.now.replace("|", "")).toBe(CODE);
    f.back(); f.type("3"); expect(f.now).toBe("FKAM-Z3|ZW-PNKG-ZE5D-285V-HKE8-EZ9K");
    f.go(5); f.back(); expect(f.now).toBe("FKA|Z-3ZWP-NKGZ-E5D2-85VH-KE8E-Z9K");
    f.go(4); f.del(); expect(f.now).toBe("FKAZ-|ZWPN-KGZE-5D28-5VHK-E8EZ-9K");
  });
  it("русская раскладка: похожие буквы становятся латинскими, прочие не вводятся", () => {
    const f = field();
    f.type("асжя"); expect(f.now).toBe("AC|");
    expect(TEMPLATE).toHaveLength(CODE.length);
  });
});
