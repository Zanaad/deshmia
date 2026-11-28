// Her help inside the secret mode (SPEC §17.4): the call button, contacts, and advice for women and teens
import { useTranslation } from 'react-i18next';
import { FALLBACK_EMERGENCY } from '@deshmia/shared/api-types';

// Filled from SPEC §23 (verified numbers only); null renders "to be confirmed"
const CONTACTS: { key: string; number: string | null }[] = [
  { key: 'emergency', number: null },
  { key: 'police', number: null },
  { key: 'hotline', number: null },
  { key: 'astra', number: null },
];
const SECTIONS = ['signs', 'teen', 'reach', 'evidence', 'steps'];

// A tel: link, so the dialer opens even if the alert to ASTRA fails (SPEC §5.6)
export function CallButton({ onCall }: { onCall: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <a className="call-button" href={`tel:${FALLBACK_EMERGENCY}`} onClick={onCall}>
        {t('sticker.secret.call', { number: FALLBACK_EMERGENCY })}
      </a>
      <p className="hint">{t('sticker.secret.callNote', { number: FALLBACK_EMERGENCY })}</p>
    </>
  );
}

export function Help() {
  const { t } = useTranslation();
  return (
    <div className="help">
      <p>{t('safe.intro')}</p>
      <dl className="contacts">
        {CONTACTS.map(({ key, number }) => (
          <div key={key}>
            <dt>{t(`safe.contacts.${key}`)}</dt>
            <dd>{number ? <a href={`tel:${number}`}>{number}</a> : t('safe.toConfirm')}</dd>
          </div>
        ))}
      </dl>
      {SECTIONS.map((id) => (
        <details key={id}>
          <summary>{t(`safe.${id}.title`)}</summary>
          <ul>
            {(t(`safe.${id}.items`, { returnObjects: true }) as string[]).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>
      ))}
      <p className="hint">{t('safe.privacy')}</p>
    </div>
  );
}
