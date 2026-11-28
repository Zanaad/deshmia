// Public verifier: checks a .deshmia file in this browser and uploads nothing (SPEC §15, §17.3 screen 7)
import { DownloadSimpleIcon } from '@phosphor-icons/react';
import { useState, type ChangeEvent, type DragEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { keysJsonSchema, opensslVerifyCommand, type Bundle } from '@deshmia/shared/bundle';
import { canonicalBytes } from '@deshmia/shared/canonical';
import { FieldRows } from '../components/Fields.tsx';
import { HashText } from '../components/HashText.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { Stamp } from '../stamp/Stamp.tsx';
import { fileMatches, fromB64, verifyBundle, type Verification } from '../verify/verifyBundle.ts';

const glyph = (ok: boolean | null) => (ok === null ? '–' : ok ? '✓' : '✕');
const SAMPLES = ['intact', 'edited', 'foreign-key', 'intake'] as const; // SPEC §22 M8
const showSamples = import.meta.env.VITE_SHOW_SAMPLES === 'true';

// Saved from memory: the export sends nothing anywhere (invariant 8)
function save(name: string, bytes: Uint8Array<ArrayBuffer>, type: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// The TSA token and the exact bytes it covers, for the §15 OpenSSL check
function exportForOpenssl(bundle: Bundle) {
  save('timestamp.tsr', fromB64(bundle.timestamp.response_b64), 'application/timestamp-reply');
  save('manifest.json', canonicalBytes(bundle.manifest), 'application/json');
}

export function Verify() {
  const { t } = useTranslation();
  const [result, setResult] = useState<Verification>();
  const [keysFailed, setKeysFailed] = useState(false);
  const [match, setMatch] = useState<boolean>();

  async function check(text: Promise<string>) {
    setResult(undefined);
    setMatch(undefined);
    try {
      // Requests go only to this origin: ASTRA's public keys (SPEC §15 step 3) and the samples
      const keys = keysJsonSchema.parse(await (await fetch('/keys.json')).json());
      setKeysFailed(false);
      setResult(await verifyBundle(await text, keys));
    } catch {
      setKeysFailed(true);
    }
  }

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // so choosing the same file again re-checks it
    if (file) void check(file.text());
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file) void check(file.text());
  }

  // Hashed here; the original never leaves this browser (SPEC §15)
  async function checkFile(bytes: Promise<ArrayBuffer>) {
    setMatch(await fileMatches(result!.bundle!, new Uint8Array(await bytes)));
  }

  function onOriginal(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void checkFile(file.arrayBuffer());
  }

  const bundle = result?.bundle;
  const manifest = bundle?.manifest;
  return (
    <Sheet
      margin={
        result &&
        bundle && (
          // Keyed so a new result replays the press or the crack
          <Stamp
            key={`${bundle.manifest_sha256}-${result.intact}`}
            state={result.intact ? 'intact' : 'broken'}
            protocolNo={bundle.manifest.protocol_no}
            time={result.time?.genTime ?? bundle.timestamp.gen_time}
            hash={bundle.manifest_sha256}
          />
        )
      }
    >
      <h1>{t('pages.verify')}</h1>
      <p>{t('verify.intro')}</p>
      {/* The in-tray: drop a file here or choose one (SPEC §17.3 screen 7) */}
      <label
        onDragOver={(e) => e.preventDefault()}
        onDrop={onDrop}
        style={{
          display: 'block',
          border: '1px dashed var(--edge)',
          padding: 'var(--space-3)',
          textAlign: 'center',
        }}
      >
        {t('verify.drop')}
        <br />
        <input type="file" accept=".deshmia,application/json" onChange={onFile} />
      </label>
      {showSamples && (
        <p>
          {t('verify.samples.title')}{' '}
          {SAMPLES.map((name) => (
            <button
              key={name}
              type="button"
              style={{ marginRight: 'var(--space-1)' }}
              onClick={() => void check(fetch(`/samples/${name}.deshmia`).then((r) => r.text()))}
            >
              {t(`verify.samples.${name}`)}
            </button>
          ))}
        </p>
      )}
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
          {/* A sample must never pass as a real record */}
          {result.keyId?.startsWith('demo-') && <p className="caution">⚠ {t('verify.demoKey')}</p>}
          <ol>
            {result.steps.map(({ name, ok }) => (
              <li key={name} style={{ color: ok === false ? 'var(--broken)' : undefined }}>
                {glyph(ok)} <strong>{t(`verify.steps.${name}.name`)}</strong>:{' '}
                {t(`verify.steps.${name}.check`)} (
                {t(ok === null ? 'verify.notRun' : ok ? 'verify.passed' : 'verify.failed')})
              </li>
            ))}
          </ol>
          {result.bodyAltered && (
            <p role="alert" className="broken">
              ✕ {t('verify.bodyChanged')}
            </p>
          )}
          {bundle && manifest && (
            <>
              <dl>
                <dt>{t('caseDetail.mode')}</dt>
                <dd>{t(`trust.${manifest.mode}`)}</dd>
                <dt>{t('verify.protocolNo')}</dt>
                <dd className="mono">{manifest.protocol_no}</dd>
                <FieldRows fields={manifest.fields} changed={result.changed} />
                <dt>{t('verify.notRevealed')}</dt>
                <dd>
                  {manifest.not_revealed.length === 0
                    ? t('verify.notRevealedNone')
                    : manifest.not_revealed
                        .map((item) => `${item.name} (${t(`verify.dirs.${item.dir}`)})`)
                        .join(', ')}
                </dd>
                <dt>{t('verify.fingerprint')}</dt>
                <dd>
                  <HashText>{bundle.manifest_sha256}</HashText>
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

              <h2>{t('verify.openssl')}</h2>
              <pre className="mono" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {opensslVerifyCommand(bundle.manifest_sha256)}
              </pre>
              <p>
                <button type="button" onClick={() => exportForOpenssl(bundle)}>
                  <DownloadSimpleIcon size={20} weight="light" aria-hidden /> {t('verify.export')}
                </button>
              </p>
            </>
          )}
          {manifest?.mode === 'intake' && (
            <>
              <p>{t('verify.file.intro')}</p>
              <label>
                {t('verify.file.check')} <input type="file" onChange={onOriginal} />
              </label>
              {showSamples && (
                <p>
                  <button
                    type="button"
                    onClick={() =>
                      void checkFile(fetch('/samples/intake.txt').then((r) => r.arrayBuffer()))
                    }
                  >
                    {t('verify.samples.intakeFile')}
                  </button>
                </p>
              )}
              {match !== undefined && (
                <p style={{ color: match ? 'var(--intact)' : 'var(--broken)' }}>
                  {match
                    ? `✓ ${t('verify.file.match')}: ${t('verify.file.matchNote')}`
                    : `✕ ${t('verify.file.noMatch')}: ${t('verify.file.noMatchNote')}`}
                </p>
              )}
            </>
          )}
        </section>
      )}
    </Sheet>
  );
}
