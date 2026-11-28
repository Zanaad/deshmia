// Safe first step page and its entry: stores nothing, sends nothing after load (SPEC §17.4)
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import '@fontsource/source-serif-4/600.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/600.css';
import '../styles/tokens.css';
import '../styles/global.css';
import { applyLang, LANGS, type Lang } from '../i18n/index.ts';
import { LangMenu } from '../components/Menu.tsx';
import { QuickExit } from '../components/QuickExit.tsx';
import { Sheet } from '../components/Sheet.tsx';

// Filled from SPEC §23 (verified numbers only); null renders "to be confirmed"
const CONTACTS: { key: string; number: string | null }[] = [
  { key: 'emergency', number: null },
  { key: 'police', number: null },
  { key: 'hotline', number: null },
  { key: 'astra', number: null },
];

const fromUrl = new URLSearchParams(location.search).get('lang');
const initial: Lang = LANGS.find((code) => code === fromUrl) ?? 'sq';
applyLang(initial);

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
    applyLang(code);
    // In-page switch: no reload, no request, and no extra history entry
    history.replaceState(null, '', `?lang=${code}`);
    setLang(code);
  }

  return (
    <>
      {/* No name or logo: the bar holds only the language and the way out */}
      <header className="header">
        <div className="header-inner">
          <div className="header-tools">
            <LangMenu lang={lang} onChange={switchTo} />
            <QuickExit />
          </div>
        </div>
      </header>
      <Sheet>
        <h1>{t('safe.title')}</h1>
        <p className="lead">{t('safe.intro')}</p>
        <p className="note">{t('safe.privacy')}</p>

        <h2>{t('safe.now.title')}</h2>
        <dl className="contacts">
          {CONTACTS.map(({ key, number }) => (
            <div key={key}>
              <dt>{t(`safe.contacts.${key}`)}</dt>
              <dd>
                {number ? (
                  <a href={`tel:${number}`} className="mono">
                    {number}
                  </a>
                ) : (
                  <span className="tag caution">{t('safe.toConfirm')}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>

        <h2>{t('safe.signs.title')}</h2>
        <List k="safe.signs.items" />
        <p>{t('safe.signs.note')}</p>

        <h2>{t('safe.reach.title')}</h2>
        <List k="safe.reach.items" />

        <h2>{t('safe.evidence.title')}</h2>
        <List k="safe.evidence.items" />

        <h2>{t('safe.steps.title')}</h2>
        <List k="safe.steps.items" />

        <p className="muted">{t('safe.footer')}</p>
      </Sheet>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SafeStep />
  </StrictMode>,
);
