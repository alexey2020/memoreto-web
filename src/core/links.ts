/** Кусок заметки: обычный текст или ссылка */
export interface Piece { text: string; href?: string }

const LINK = /(?:https?:\/\/|www\.)[^\s<>"«»“”]+/gi;

/** Знаки сразу после адреса — это уже предложение. Скобка остаётся, если открыта в самом адресе */
function trim(url: string): string {
  for (;;) {
    const last = url.at(-1)!;
    const pair = { ")": "(", "]": "[", "}": "{" }[last];
    if (pair ? url.split(last).length > url.split(pair).length : /[.,;:!?…'’*]/.test(last)) url = url.slice(0, -1);
    else return url;
  }
}

/** Разбить текст на обычный и ссылки; вместе куски дают ровно исходный текст */
export function linkify(text: string): Piece[] {
  const out: Piece[] = [];
  let from = 0;
  for (const m of text.matchAll(LINK)) {
    // Середина слова: «awww.» — не адрес
    if (/[\p{L}\p{N}]/u.test(text[m.index - 1] ?? "")) continue;
    const url = trim(m[0]);
    if (!/^(https?:\/\/|www\.)[\p{L}\p{N}[]/iu.test(url)) continue;
    const href = /^www/i.test(url) ? `https://${url}` : url;
    if (m.index > from) out.push({ text: text.slice(from, m.index) });
    out.push({ text: url, href });
    from = m.index + url.length;
  }
  if (from < text.length) out.push({ text: text.slice(from) });
  return out;
}
