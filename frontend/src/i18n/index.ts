// Loads the shared translations: en by default and as fallback (SPEC §17.2)
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { HTML_LANG, LANGS, type Lang } from '@deshmia/shared/api-types';
import bcms from '@deshmia/shared/i18n/bcms.json';
import en from '@deshmia/shared/i18n/en.json';
import mk from '@deshmia/shared/i18n/mk.json';
import sq from '@deshmia/shared/i18n/sq.json';

export { LANGS, type Lang };

// Console choice from localStorage; storage can throw in locked-down browsers
function savedLang(): Lang {
  try {
    const saved = localStorage.getItem('lang');
    return LANGS.find((l) => l === saved) ?? 'en';
  } catch {
    return 'en';
  }
}

// Switches the strings and <html lang> together; bcms is tagged hbs (BCP 47)
export function applyLang(code: Lang) {
  void i18n.changeLanguage(code);
  document.documentElement.lang = HTML_LANG[code];
}

// A visitor's choice, remembered in this browser only
export function chooseLang(code: Lang) {
  applyLang(code);
  try {
    localStorage.setItem('lang', code);
  } catch {
    // storage blocked: the choice lasts for this page only
  }
}

void i18n.use(initReactI18next).init({
  resources: {
    sq: { translation: sq },
    en: { translation: en },
    mk: { translation: mk },
    bcms: { translation: bcms },
  },
  lng: savedLang(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});
document.documentElement.lang = HTML_LANG[i18n.language as Lang];
