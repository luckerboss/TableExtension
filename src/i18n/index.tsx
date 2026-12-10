import { createContext, useContext, useEffect, type ReactNode } from "react";
import type { Language } from "../board/model";
import { ru } from "./ru";
import { en } from "./en";
import { es } from "./es";

export type TranslationKey = keyof typeof ru;
const dictionaries = { ru, en, es };
const locales: Record<Language, string> = { ru: "ru-RU", en: "en-US", es: "es-ES" };
export function getI18n(value?: Language) {
  const language: Language = value === "en" || value === "es" ? value : "ru";
  return {
    language,
    locale: locales[language],
    t: dictionaries[language] as Record<TranslationKey, string>,
  };
}

const I18nContext = createContext(getI18n());
export const useI18n = () => useContext(I18nContext);

export function I18nProvider({ language, children }: {
  language: Language;
  children: ReactNode;
}) {
  const value = getI18n(language);
  useEffect(() => {
    document.documentElement.lang = value.language;
    document.title = value.t.pageTitle;
  }, [value.language, value.t.pageTitle]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
