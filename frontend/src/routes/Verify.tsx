// Public verifier: checks a .deshmia file in this browser and uploads nothing (SPEC §15, §17.3)
import { useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { keysJsonSchema } from '@deshmia/shared/bundle';
import { HashText } from '../components/HashText.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { verifyBundle, type Verification } from '../verify/verifyBundle.ts';

const glyph = (ok: boolean | null) => (ok === null ? '–' : ok ? '✓' : '✕');

export function Verify() {
  const { t } = useTranslation();
  const [result, setResult] = useState<Verification>();
  const [keysFailed, setKeysFailed] = useState(false);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // so choosing the same file again re-checks it
    if (!file) return;
    setResult(undefined);
    try {
      // The only request: ASTRA's public keys from this origin (SPEC §15 step 3)
      const keys = keysJsonSchema.parse(await (await fetch('/keys.json')).json());
      setKeysFailed(false);
      setResult(await verifyBundle(await file.text(), keys));
    } catch {
      setKeysFailed(true);
    }
  }

  const manifest = result?.bundle?.manifest;
  return (
    <Sheet>
      <h1>{t('pages.verify')}</h1>
      <p>{t('verify.intro')}</p>
      <label>
        {t('verify.choose')}{' '}
        <input type="file" accept=".deshmia,application/json" onChange={(e) => void onFile(e)} />
      </label>
      {keysFailed && <p role="alert">{t('verify.keysUnavailable')}</p>}

      {result && (
        <section aria-live="polite">
          <h2
            style={{
              color: result.intact ? 'var(--intact)' : 'var(--broken)',
              marginTop: 'var(--space-3)',
            }}
          >
            {result.intact ? `✓ ${t('verify.intact')}` : `✕ ${t('verify.broken')}`}
          </h2>
          {result.failed && (
            <p>{t('verify.brokenAt', { step: t(`verify.steps.${result.failed}.name`) })}</p>
          )}
          <ol>
            {result.steps.map(({ name, ok }) => (
              <li key={name} style={{ color: ok === false ? 'var(--broken)' : undefined }}>
                {glyph(ok)} <strong>{t(`verify.steps.${name}.name`)}</strong>:{' '}
                {t(`verify.steps.${name}.check`)} (
                {t(ok === null ? 'verify.notRun' : ok ? 'verify.passed' : 'verify.failed')})
              </li>
            ))}
          </ol>
          {manifest && (
            <dl>
              <dt>{t('verify.protocolNo')}</dt>
              <dd>{manifest.protocol_no}</dd>
              <dt>{t('verify.fingerprint')}</dt>
              <dd>
                <HashText>{result.bundle!.manifest_sha256}</HashText>
              </dd>
              {result.time && (
                <>
                  <dt>{t('verify.timestamp')}</dt>
                  <dd>
                    {t('verify.timestampValue', {
                      time: result.time.genTime,
                      tsa: result.time.tsaName,
                    })}
                  </dd>
                </>
              )}
            </dl>
          )}
        </section>
      )}
    </Sheet>
  );
}
