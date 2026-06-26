import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en.json";
import ar from "./ar.json";

if (!i18n.isInitialized) {
  i18n.use(initReactI18next).init({
    resources: { en: { translation: en }, ar: { translation: ar } },
    lng: typeof window !== "undefined" ? localStorage.getItem("sims_lang") || "en" : "en",
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
}

export function setLanguage(lng: "en" | "ar") {
  i18n.changeLanguage(lng);
  if (typeof window !== "undefined") {
    localStorage.setItem("sims_lang", lng);
    document.documentElement.lang = lng;
    document.documentElement.dir = lng === "ar" ? "rtl" : "ltr";
  }
}

export default i18n;
