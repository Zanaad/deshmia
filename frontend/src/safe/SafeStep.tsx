// Safe first step page and its entry: stores nothing, sends nothing after load (SPEC §17.4)
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import '@fontsource/source-serif-4/600.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/600.css';
import '../styles/tokens.css';
import '../styles/global.css';
import i18n from 'i18next';
import '../i18n/index.ts';
import { QuickExit } from '../components/QuickExit.tsx';
import { Sheet } from '../components/Sheet.tsx';

// Filled from SPEC §23 (verified numbers only); null renders "to be confirmed"
const CONTACTS: { key: string; number: string | null }[] = [
  { key: 'emergency', number: null },
  { key: 'police', number: null },
  { key: 'hotline', number: null },
  { key: 'astra', number: null },
];

const LANGS = [
  ['sq', 'SQ'],
  ['en', 'EN'],
] as const;
type Lang = (typeof LANGS)[number][0];

const fromUrl = new URLSearchParams(location.search).get('lang');
const initial: Lang = LANGS.find(([code]) => code === fromUrl)?.[0] ?? 'sq';
void i18n.changeLanguage(initial);
document.documentElement.lang = initial;

function List({ k }: { k: string }) {
  const { t } = useTranslation();
  return (
    <ul>
      {(t(k, { returnObjects: true }) as string[]).map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

function SafeStep() {
  const { t } = useTranslation();
  const [lang, setLang] = useState<Lang>(initial);

  function switchTo(code: Lang) {
    void i18n.changeLanguage(code);
    document.documentElement.lang = code;
    // In-page switch: no reload, no request, and no extra history entry
    history.replaceState(null, '', `?lang=${code}`);
    setLang(code);
  }

  return (
    <Sheet>
      <QuickExit />
      <nav aria-label={t('safe.language')}>
        {LANGS.map(([code, label]) => (
          <button
            key={code}
            type="button"
            aria-pressed={lang === code}
            onClick={() => switchTo(code)}
            style={{ marginRight: 'var(--space-1)', fontWeight: lang === code ? 600 : 400 }}
          >
            {label}
          </button>
        ))}
      </nav>

      <h1 style={{ marginTop: 'var(--space-3)' }}>{t('safe.title')}</h1>
      <p>{t('safe.intro')}</p>
      <p style={{ color: 'var(--ink-muted)' }}>{t('safe.privacy')}</p>

      <h2>{t('safe.now.title')}</h2>
      <ul>
        {CONTACTS.map(({ key, number }) => (
          <li key={key}>
            {t(`safe.contacts.${key}`)}:{' '}
            {number ? (
              <strong style={{ fontFamily: 'var(--font-mono)' }}>{number}</strong>
            ) : (
              <em style={{ color: 'var(--caution)' }}>{t('safe.toConfirm')}</em>
            )}
          </li>
        ))}
      </ul>

      <h2>{t('safe.signs.title')}</h2>
      <List k="safe.signs.items" />
      <p>{t('safe.signs.note')}</p>

      <h2>{t('safe.reach.title')}</h2>
      <List k="safe.reach.items" />

      <h2>{t('safe.evidence.title')}</h2>
      <List k="safe.evidence.items" />

      <h2>{t('safe.steps.title')}</h2>
      <List k="safe.steps.items" />

      <p style={{ color: 'var(--ink-muted)' }}>{t('safe.footer')}</p>
    </Sheet>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SafeStep />
  </StrictMode>,
);
