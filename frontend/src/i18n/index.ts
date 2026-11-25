// Loads the shared translations: sq by default, en as fallback (SPEC §17.2)
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '@deshmia/shared/i18n/en.json';
import sq from '@deshmia/shared/i18n/sq.json';

export const LANGS = ['sq', 'en'] as const;
export type Lang = (typeof LANGS)[number];

// Console choice from localStorage; storage can throw in locked-down browsers
function savedLang(): Lang {
  try {
    const saved = localStorage.getItem('lang');
    return LANGS.find((l) => l === saved) ?? 'sq';
  } catch {
    return 'sq';
  }
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, sq: { translation: sq } },
  lng: savedLang(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});
document.documentElement.lang = i18n.language;
