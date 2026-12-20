/**
 * Enter в многострочных полях: на компьютере Enter — готово, Ctrl+Enter или Cmd+Enter — новая строка.
 * На телефоне у экранной клавиатуры нет Ctrl, поэтому там Enter остаётся переносом строки.
 */
const TOUCH = matchMedia("(hover: none) and (pointer: coarse)");
export const touch = () => TOUCH.matches;

export function enterKey(e: React.KeyboardEvent<HTMLTextAreaElement>, done: () => void) {
  if (e.key !== "Enter" || e.nativeEvent.isComposing || e.shiftKey || e.altKey) return;
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    // Так перенос попадает в историю правки, и Ctrl+Z его отменяет
    document.execCommand("insertText", false, "\n");
    return;
  }
  if (touch()) return;
  e.preventDefault();
  done();
}
