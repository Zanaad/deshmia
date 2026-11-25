// Loads the shared translations; en is the fallback (SPEC §17.2)
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '@deshmia/shared/i18n/en.json';
import sq from '@deshmia/shared/i18n/sq.json';

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    sq: { translation: sq },
  },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});
