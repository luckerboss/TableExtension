import { createContext, useContext, useEffect, type ReactNode } from "react";
import type { Language } from "../board/model";
import { ru } from "./ru";
import { en } from "./en";

export type TranslationKey = keyof typeof ru;
export function getI18n(value?: Language) {
  const language: Language = value === "en" ? "en" : "ru";
  return {
    language,
    locale: language === "en" ? "en-US" : "ru-RU",
    t: (language === "en" ? en : ru) as Record<TranslationKey, string>,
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
