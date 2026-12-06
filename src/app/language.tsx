import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { type CountKey, type Language, LANGUAGES, type MessageKey, type MessageValues, parseLanguage, translate, translateCount } from "./i18n";

const LANGUAGE_KEY = "language";

interface LanguageState {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: MessageKey, values?: MessageValues) => string;
  tn: (key: CountKey, count: number, values?: MessageValues) => string;
}

const LanguageContext = createContext<LanguageState>({
  language: "en-us",
  setLanguage: () => {},
  t: (key, values) => translate(LANGUAGES["en-us"].messages, key, values),
  tn: (key, count, values) => translateCount("en-us", key, count, values),
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setCurrent] = useState(() => parseLanguage(localStorage.getItem(LANGUAGE_KEY)));

  useEffect(() => {
    document.documentElement.lang = LANGUAGES[language].lang;
  }, [language]);

  const setLanguage = useCallback((next: Language) => {
    setCurrent(next);
    localStorage.setItem(LANGUAGE_KEY, next);
  }, []);

  const value = useMemo<LanguageState>(() => ({
    language,
    setLanguage,
    t: (key, values) => translate(LANGUAGES[language].messages, key, values),
    tn: (key, count, values) => translateCount(language, key, count, values),
  }), [language, setLanguage]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}
