// Header dropdowns on a native <details>: they close on a choice or a click outside
import { CaretDownIcon, CheckIcon, GlobeIcon } from '@phosphor-icons/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LANGS, type Lang } from '../i18n/index.ts';

export function Menu({
  summary,
  label,
  children,
}: {
  summary: ReactNode;
  label?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const close = () => ref.current?.removeAttribute('open');
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  return (
    <details className="menu" ref={ref}>
      <summary aria-label={label}>
        {summary}
        <CaretDownIcon size={12} aria-hidden />
      </summary>
      <div className="menu-panel" onClick={close}>
        {children}
      </div>
    </details>
  );
}

// No flags: Albanian and BCMS are each spoken across several countries
export function LangMenu({ lang, onChange }: { lang: Lang; onChange: (code: Lang) => void }) {
  const { t } = useTranslation();
  return (
    <Menu
      label={t('console.language')}
      summary={
        <>
          <GlobeIcon size={20} weight="light" aria-hidden />
          {lang.toUpperCase()}
        </>
      }
    >
      {LANGS.map((code) => (
        <button
          key={code}
          type="button"
          aria-current={lang === code}
          onClick={() => onChange(code)}
        >
          <span className="menu-code">{code.toUpperCase()}</span>
          {t(`languages.${code}`)}
          {lang === code && <CheckIcon size={16} aria-hidden className="menu-check" />}
        </button>
      ))}
    </Menu>
  );
}
