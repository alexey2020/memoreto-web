/** Поле для кода: XXXX-XXXX-… Дефисы стоят сами, человек вводит и стирает только буквы и цифры. */
const LEN = 28;
export const template = (len: number) => Array(len / 4).fill("XXXX").join("-");
export const TEMPLATE = template(LEN);

// Русские буквы, неотличимые на вид от латинских: раскладку часто забывают переключить
const RU = "АВСЕНКМРТХ";
const LAT = "ABCEHKMPTX";
const clean = (s: string) => [...s.toUpperCase()].map((c) => (RU.includes(c) ? LAT[RU.indexOf(c)] : c)).filter((c) => /[0-9A-Z]/.test(c)).join("");
/** После полной четвёрки дефис уже стоит, и курсор за ним */
const format = (raw: string, len: number) => raw.replace(/.{4}/g, "$&-").slice(0, template(len).length);

/** Что было в поле → что стало после нажатия или вставки; caret — место курсора в новом тексте */
export function editCode(before: string, text: string, caret: number, forward = false, len = LEN): { value: string; caret: number } {
  const old = clean(before);
  let raw = clean(text);
  let at = clean(text.slice(0, caret)).length;
  if (raw === old && text.length < before.length) {
    // Стёрли только дефис: человек имел в виду соседний знак
    if (!forward) at = Math.max(0, at - 1);
    raw = raw.slice(0, at) + raw.slice(at + 1);
  } else if (raw.length > len && old.length === len && text.length === before.length + 1) {
    // Поле заполнено: лишний знак в середине не должен вытолкнуть последний
    raw = old;
    at--;
  }
  raw = raw.slice(0, len);
  at = Math.min(at, raw.length);
  return { value: format(raw, len), caret: Math.min(at + Math.floor(at / 4), template(len).length) };
}
