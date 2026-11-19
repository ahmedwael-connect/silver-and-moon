import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en.json";

export function applyDocumentDirection(language: string): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = language;
    document.documentElement.dir = i18n.dir(language);
  }
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
  },
  lng: "en",
  fallbackLng: "en",
  interpolation: {
    escapeValue: false,
  },
});

i18n.on("languageChanged", applyDocumentDirection);
applyDocumentDirection(i18n.language);

export { i18n };
