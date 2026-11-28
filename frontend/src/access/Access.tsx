// Her access (SPEC §5.5, §5.6): her code, her records, sending files and links, the danger button. Stores nothing
import { DownloadSimpleIcon } from '@phosphor-icons/react';
import { StrictMode, useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import '@fontsource/source-serif-4/600.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '../styles/tokens.css';
import '../styles/global.css';
import {
  FALLBACK_EMERGENCY,
  type ClientCaseResponse,
  type ClientRecordResponse,
  type CreateAlertResponse,
} from '@deshmia/shared/api-types';
import { INTAKE_MEDIA_TYPES } from '@deshmia/shared/bundle';
import { API, api, ApiError } from '../api.ts';
import { FieldRows } from '../components/Fields.tsx';
import { UtcTime } from '../components/HashText.tsx';
import { LangMenu } from '../components/Menu.tsx';
import { QuickExit } from '../components/QuickExit.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { applyLang, LANGS, type Lang } from '../i18n/index.ts';

// Language from the address only, like the safe page: nothing is saved in her browser
const fromUrl = new URLSearchParams(location.search).get('lang');
const initial: Lang = LANGS.find((code) => code === fromUrl) ?? 'sq';
applyLang(initial);

function SignIn({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError(undefined);
    try {
      await api('/client/login', { code: new FormData(form).get('code') });
      form.reset(); // the code leaves the page at once
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.messageKey : 'errors.internal');
    }
    setBusy(false);
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="form">
      <label>
        {t('client.codeLabel')}
        {/* Plain text with autocomplete off: a password field would make the browser offer to save it */}
        <input
          name="code"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          required
        />
      </label>
      <p className="muted">{t('client.codeHint')}</p>
      {error && (
        <p role="alert" className="broken">
          ✕ {t(error)}
        </p>
      )}
      <div>
        <button type="submit" className="primary" disabled={busy}>
          {t('client.signIn')}
        </button>
      </div>
    </form>
  );
}

function Record({
  id,
  downloadsAllowed,
  lang,
  onBack,
}: {
  id: string;
  downloadsAllowed: boolean;
  lang: Lang;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [record, setRecord] = useState<ClientRecordResponse>();
  useEffect(() => {
    void api<ClientRecordResponse>(`/client/seals/${id}`).then(setRecord, onBack);
  }, [id, onBack]);
  if (!record) return null;
  return (
    <section>
      <p>
        <button type="button" onClick={onBack}>
          {t('client.back')}
        </button>
      </p>
      <h2 className="mono">{record.protocolNo}</h2>
      <dl className="record">
        <dt>{t('caseDetail.mode')}</dt>
        <dd>
          {t(`caseDetail.modes.${record.mode}`)} · {t(`trust.${record.mode}`)}
        </dd>
        <FieldRows fields={record.fields} />
      </dl>
      {downloadsAllowed ? (
        <>
          <p className="caution">⚠ {t('client.downloadWarning')}</p>
          <div className="actions">
            <a
              className="button"
              href={`${API}/client/seals/${id}/certificate.pdf?lang=${lang}`}
              download
            >
              <DownloadSimpleIcon size={20} weight="light" aria-hidden />
              {t('seal.downloadCertificate')}
            </a>
            <a className="button" href={`${API}/client/seals/${id}/bundle`} download>
              <DownloadSimpleIcon size={20} weight="light" aria-hidden />
              {t('seal.downloadBundle')}
            </a>
          </div>
        </>
      ) : (
        <p className="muted">{t('client.downloadsOff')}</p>
      )}
    </section>
  );
}

// The danger button (SPEC §5.6). It is a tel: link, so the dialer opens even if anything else fails.
// Signed in, the same tap alerts ASTRA at once; her location follows if she allows it
function DangerButton({ number, signedIn }: { number: string; signedIn: boolean }) {
  const { t } = useTranslation();
  function alertAstra() {
    if (!signedIn) return;
    void api<CreateAlertResponse>('/client/alert', {})
      .then(({ id }) =>
        navigator.geolocation?.getCurrentPosition(
          ({ coords }) =>
            void api(`/client/alert/${id}/location`, {
              lat: coords.latitude,
              lng: coords.longitude,
              accuracy: coords.accuracy,
            }).catch(() => undefined),
          () => undefined, // she declined, or no fix: the alert without a location stands
          { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
        ),
      )
      .catch(() => undefined);
  }
  return (
    <section>
      <a className="danger-button" href={`tel:${number}`} onClick={alertAstra}>
        ⚠ {t('client.danger.button')}
      </a>
      <p className="muted">
        {t(signedIn ? 'client.danger.noteSignedIn' : 'client.danger.note', { number })}
      </p>
    </section>
  );
}

const SEND_MAX_BYTES = 20 * 1024 * 1024; // SPEC §5.6
// Windows browsers report .zip files under the legacy type
const typeOf = (file: File) =>
  file.type === 'application/x-zip-compressed' ? 'application/zip' : file.type;

// Two big buttons, nothing to fill in (SPEC §5.6): the caseworker sorts everything later
function SendToAstra() {
  const { t } = useTranslation();
  const picker = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<'idle' | 'question' | 'stop' | 'link' | 'sending' | 'sent'>(
    'idle',
  );
  const [link, setLink] = useState('');
  const [error, setError] = useState<string>();

  async function sendFile(file: File | undefined) {
    if (!file) return;
    setError(undefined);
    const type = typeOf(file);
    if (!(INTAKE_MEDIA_TYPES as readonly string[]).includes(type)) {
      return setError('client.send.badType');
    }
    if (file.size === 0 || file.size > SEND_MAX_BYTES) return setError('client.send.badSize');
    setStep('sending');
    const res = await fetch(`${API}/client/uploads/file`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': type },
      body: file,
    }).catch(() => undefined);
    setStep(res?.ok ? 'sent' : 'idle');
    if (!res?.ok) setError(res?.status === 429 ? 'errors.rateLimited' : 'client.send.failed');
  }

  async function sendLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    setStep('sending');
    try {
      await api('/client/uploads/link', { url: link.trim() });
      setLink('');
      setStep('sent');
    } catch (err) {
      setStep('link');
      setError(
        err instanceof ApiError && err.code === 'VALIDATION'
          ? 'client.send.badLink'
          : 'client.send.failed',
      );
    }
  }

  return (
    <section>
      <h2>{t('client.send.title')}</h2>
      {step === 'sent' && (
        <p role="status" className="intact">
          ✓ {t('client.send.sent')}
        </p>
      )}
      {(step === 'idle' || step === 'sent') && (
        <div className="send-buttons">
          <button type="button" className="primary" onClick={() => setStep('question')}>
            {t('client.send.file')}
          </button>
          <button type="button" onClick={() => setStep('link')}>
            {t('client.send.link')}
          </button>
        </div>
      )}
      {/* Invariant 12: content showing anyone under 18 in a sexual or intimate way is never sent */}
      {step === 'question' && (
        <fieldset>
          <legend>{t('client.send.under18')}</legend>
          <div className="actions">
            <button type="button" onClick={() => setStep('stop')}>
              {t('common.yes')}
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setStep('idle');
                picker.current?.click(); // the tap that opens her photos or files
              }}
            >
              {t('common.no')}
            </button>
          </div>
        </fieldset>
      )}
      {step === 'stop' && (
        <>
          <p role="alert" className="broken">
            ✕ {t('client.send.under18Stop')}
          </p>
          <button type="button" onClick={() => setStep('idle')}>
            {t('client.back')}
          </button>
        </>
      )}
      <input
        ref={picker}
        type="file"
        hidden
        accept={`${INTAKE_MEDIA_TYPES.join(',')},.zip`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          void sendFile(file);
        }}
      />
      {step === 'link' && (
        <form onSubmit={(e) => void sendLink(e)} className="form">
          <label>
            {t('client.send.linkLabel')}
            <input
              type="url"
              inputMode="url"
              autoComplete="off"
              required
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://"
            />
          </label>
          <div className="actions">
            <button type="submit" className="primary">
              {t('client.send.submit')}
            </button>
            <button type="button" onClick={() => setStep('idle')}>
              {t('client.back')}
            </button>
          </div>
        </form>
      )}
      {step === 'sending' && <p className="muted">{t('client.send.sending')}</p>}
      {error && (
        <p role="alert" className="broken">
          ✕ {t(error)}
        </p>
      )}
    </section>
  );
}

function Access() {
  const { t } = useTranslation();
  const [lang, setLang] = useState<Lang>(initial);
  // undefined: checking; null: signed out
  const [mine, setMine] = useState<ClientCaseResponse | null>();
  const [open, setOpen] = useState<string>();

  const load = () =>
    void api<ClientCaseResponse>('/client/case').then(setMine, () => {
      setOpen(undefined);
      setMine(null);
    });
  useEffect(load, []);

  function switchTo(code: Lang) {
    applyLang(code);
    // In-page switch: no reload and no extra history entry
    history.replaceState(null, '', `?lang=${code}`);
    setLang(code);
  }

  return (
    <>
      {/* No name or logo, as on the safe page */}
      <header className="header">
        <div className="header-inner">
          <div className="header-tools">
            <LangMenu lang={lang} onChange={switchTo} />
            <QuickExit client />
          </div>
        </div>
      </header>
      <Sheet narrow>
        <DangerButton number={mine?.emergencyNumber ?? FALLBACK_EMERGENCY} signedIn={!!mine} />
        <h1>{t('client.title')}</h1>
        <p className="note">{t('client.privacy')}</p>
        {mine === null && <SignIn onDone={load} />}
        {mine && !open && <SendToAstra />}
        {mine && open && (
          <Record
            id={open}
            downloadsAllowed={mine.downloadsAllowed}
            lang={lang}
            onBack={() => setOpen(undefined)}
          />
        )}
        {mine && !open && (
          <section>
            <h2>{t('client.records')}</h2>
            {mine.records.length === 0 ? (
              <p className="muted">{t('client.empty')}</p>
            ) : (
              <ul className="stack">
                {mine.records.map((r) => (
                  <li key={r.sealId}>
                    {/* The content opens only on tap, so a glance shows little */}
                    <button type="button" onClick={() => setOpen(r.sealId)}>
                      <span className="mono">{r.protocolNo}</span> · <UtcTime iso={r.sealedAt} /> ·{' '}
                      {t(`caseDetail.modes.${r.mode}`)} · ✓ {t('caseDetail.statuses.sealed')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </Sheet>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Access />
  </StrictMode>,
);
