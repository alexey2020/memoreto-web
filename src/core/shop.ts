export const BULLET = /^\s*(?:[-–—•*·▪◦●☐☑✓✔⬜✅]\s*|\d{1,3}[.)]\s+|\[[ xXхХ]?\]\s*)/u;
const TAIL = "(?=[\\s:.,\\-—–]|$)[\\s:.,\\-—–]*";
/** «В покупки: молоко» на любом из языков, какой бы ни был выбран */
const PREFIX = new RegExp(`^\\s*(?:${[
  `(?:(?:добавь(?:те)?|добавить|запиши(?:те)?|закинь)\\s+)?в\\s+(?:список\\s+)?покуп(?:ки|ок)${TAIL}`,
  `(?:(?:add|put)\\s+)?(?:to|on)\\s+(?:the\\s+|my\\s+)?(?:shopping(?:\\s+list)?|groceries)${TAIL}`,
  "(?:shopping(?:\\s+list)?|buy|groceries)\\s*:\\s*",
  `(?:aldonu\\s+)?(?:al|en)\\s+(?:la\\s+)?(?:a(?:ĉ|c[xh]?)et(?:oj|listo|olisto))${TAIL}`,
  "a(?:ĉ|c[xh]?)et(?:oj|u|i|listo)\\s*:\\s*",
].join("|")})`, "i");

export const hasShopPrefix = (text: string) => PREFIX.test(text);

/** Текст → покупки: с новой строки или через запятую. Запятая внутри числа («молоко 3,2%») не делит */
export const shopItems = (text: string): string[] =>
  text
    .replace(PREFIX, "")
    .split(/\n|(?<!\d)[,;]|[,;](?!\d)/)
    .map((l) => l.replace(BULLET, "").replace(/[.;,]+\s*$/, "").trim())
    .filter(Boolean)
    .map((l) => l[0].toUpperCase() + l.slice(1));
