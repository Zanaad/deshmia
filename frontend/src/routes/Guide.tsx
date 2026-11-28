// Guide for caseworkers: one page of short steps; the extension setup lives here
import { PuzzlePieceIcon } from '@phosphor-icons/react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { Sheet } from '../components/Sheet.tsx';

// TLSNotary's own listing, version 0.1.0.1501: the same build as our verifier (SPEC §20.5)
const EXTENSION_URL =
  'https://chromewebstore.google.com/detail/tlsnotary/gnoglgpcamodhflknhmafmjdahcejcgg';
const SECTIONS = ['before', 'case', 'x', 'telegram', 'file', 'after', 'police', 'safety'];

export function Component() {
  const { t } = useTranslation();
  const { hash } = useLocation();
  // A link like /guide#before lands on that section
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return (
    <Sheet>
      <h1>{t('pages.guide')}</h1>
      <p className="lead">{t('guide.intro')}</p>
      <nav aria-label={t('guide.contents')}>
        <ol>
          {SECTIONS.map((id) => (
            <li key={id}>
              <a href={`#${id}`}>{t(`guide.sections.${id}.title`)}</a>
            </li>
          ))}
        </ol>
      </nav>
      {SECTIONS.map((id) => (
        <section key={id} id={id}>
          <h2>{t(`guide.sections.${id}.title`)}</h2>
          <ol>
            {(t(`guide.sections.${id}.steps`, { returnObjects: true }) as string[]).map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {id === 'before' && (
            <a className="button" href={EXTENSION_URL} target="_blank" rel="noreferrer">
              <PuzzlePieceIcon size={20} weight="light" aria-hidden />
              {t('guide.store')}
            </a>
          )}
        </section>
      ))}
    </Sheet>
  );
}
