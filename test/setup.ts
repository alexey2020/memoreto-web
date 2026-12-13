/** Ожидания в тестах написаны по-русски, а язык среды может быть любым */
import { useLang } from "../src/core/lang";
Object.defineProperty(navigator, "languages", { value: ["ru"], configurable: true });
useLang("ru");
