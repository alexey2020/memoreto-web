import { expect, it } from "vitest";
import { secureUrl } from "../worker/index";

it("http переводится на https, остальное отдаётся на месте", () => {
  expect(secureUrl("http://my.memoreto.me/")).toBe("https://my.memoreto.me/");
  expect(secureUrl("http://my.memoreto.me/?a=1")).toBe("https://my.memoreto.me/?a=1");
  expect(secureUrl("https://my.memoreto.me/")).toBeNull();
  expect(secureUrl("http://localhost:8791/")).toBeNull();
});
