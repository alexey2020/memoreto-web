/** Адрес, по которому открыта программа: у тестовой версии своя база, и код с неё на основной не подойдёт */
export const SITE = globalThis.location?.host || "my.memoreto.me";
