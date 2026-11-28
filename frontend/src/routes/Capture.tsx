// Capture: under-18 question, risk tick on defer, X / Telegram / file tabs, live log (SPEC §5, §17.3 screen 5)
import { PuzzlePieceIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Link,
  useLoaderData,
  useNavigate,
  useSearchParams,
  type LoaderFunctionArgs,
} from 'react-router';
import {
  guessPlatform,
  messageKey,
  X_POST_URL,
  type CaptureStatusResponse,
  type CaseDetailResponse,
  type CreateMpcTlsCaptureResponse,
  type CreateSealedCaptureResponse,
} from '@deshmia/shared/api-types';
import { INTAKE_MAX_BYTES, INTAKE_MEDIA_TYPES, PLATFORMS } from '@deshmia/shared/bundle';
import { sha256Hex } from '@deshmia/shared/canonical';
import { TELEGRAM_POST_URL } from '@deshmia/shared/telegram-post';
import { api, ApiError } from '../api.ts';
import { runPlugin } from '../capture/runPlugin.ts';
import { DividerTabs } from '../components/DividerTabs.tsx';
import { Sheet } from '../components/Sheet.tsx';

// TLSNotary's own listing, version 0.1.0.1501: the same build as our verifier
const EXTENSION_URL =
  'https://chromewebstore.google.com/detail/tlsnotary/gnoglgpcamodhflknhmafmjdahcejcgg';

export const loader = ({ params }: LoaderFunctionArgs) =>
  api<CaseDetailResponse>(`/cases/${params.id}`);

const POLL_MS = 1500; // SPEC §5.1 step 8
const MAX_MS = 12 * 60_000;
// Windows browsers report .zip files under the legacy type
const mediaTypeOf = (file: File) =>
  file.type === 'application/x-zip-compressed' ? 'application/zip' : file.type;
// Links copied from Telegram lack the /s/ of the public web view the API fetches
const publicTelegramUrl = (url: string) =>
  url.replace(/^https:\/\/t\.me\/(?!s\/)/, 'https://t.me/s/');

export function Component() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const c = useLoaderData() as CaseDetailResponse;
  const [minor, setMinor] = useState<boolean>();
  const [understood, setUnderstood] = useState(false);
  // A link she sent arrives as ?url= (SPEC §5.6): fill it in, on the right tab
  const [params] = useSearchParams();
  const sent = params.get('url') ?? '';
  const [tab, setTab] = useState<'x' | 'telegram' | 'file'>(
    sent && guessPlatform(sent) === 'telegram' ? 'telegram' : 'x',
  );
  const [url, setUrl] = useState(sent);
  const [file, setFile] = useState<File>();
  const [platform, setPlatform] = useState<(typeof PLATFORMS)[number]>('whatsapp');
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string>();
  const [running, setRunning] = useState(false);
  const stopPolling = useRef<() => void>(undefined);
  useEffect(() => () => stopPolling.current?.(), []);

  const say = (step: string) => setLog((lines) => [...lines, t(`capture.log.${step}`)]);
  const fail = (key: string) => {
    stopPolling.current?.();
    setRunning(false);
    setError(key);
  };
  const failWith = (err: unknown) =>
    fail(
      err instanceof ApiError
        ? err.status === 501
          ? 'capture.notAvailable'
          : err.messageKey
        : 'errors.internal',
    );

  // A final status: go to the record, or show why not
  function settle(status: CaptureStatusResponse) {
    stopPolling.current?.();
    if (status.status === 'sealed') {
      say('sealed');
      navigate(`/seals/${status.sealId}`);
    } else {
      fail(status.rejectReason ? messageKey(status.rejectReason) : `capture.${status.status}`);
    }
  }

  function poll(captureId: string, onSealed: () => void = () => undefined) {
    const startedAt = Date.now();
    const timer = window.setInterval(async () => {
      if (Date.now() - startedAt > MAX_MS) return fail('capture.timeout');
      const status = await api<CaptureStatusResponse>(`/captures/${captureId}`).catch(
        () => undefined,
      );
      if (!status || status.status === 'pending') return; // a failed poll is retried on the next tick
      if (status.status === 'sealed') onSealed();
      settle(status);
    }, POLL_MS);
    stopPolling.current = () => window.clearInterval(timer);
  }

  async function start() {
    setError(undefined);
    setLog([]);
    if (!X_POST_URL.test(url)) return setError('errors.targetUrlInvalid');
    // Checked before creating a capture, so no token is issued for nothing (SPEC §6.2)
    if (!window.tlsn) return setError('capture.noBrowser');
    setRunning(true);
    say('waiting');
    let capture: CreateMpcTlsCaptureResponse;
    try {
      capture = await api<CreateMpcTlsCaptureResponse>(`/cases/${c.id}/captures`, {
        mode: 'mpc-tls',
        targetUrl: url,
      });
    } catch (err) {
      return failWith(err);
    }
    say('proving');
    poll(capture.captureId, () => say('received'));

    runPlugin(capture, url).catch(() => {
      fail('capture.pluginFailed');
      // The plugin's message is not sent: it can quote page content (invariant 4)
      void api(`/captures/${capture.captureId}/abandon`, { reason: 'plugin error' }).catch(
        () => undefined,
      );
    });
  }

  // Witness and intake seal in the request; a pending result waits on the TSA (SPEC §12.5)
  async function sealNow(step: string, body: () => Promise<object>) {
    setRunning(true);
    say(step);
    let result: CreateSealedCaptureResponse;
    try {
      result = await api<CreateSealedCaptureResponse>(`/cases/${c.id}/captures`, await body());
    } catch (err) {
      return failWith(err);
    }
    if (result.status !== 'pending') return settle(result);
    say('timestamp');
    poll(result.captureId);
  }

  function sealTelegram() {
    setError(undefined);
    setLog([]);
    const targetUrl = publicTelegramUrl(url);
    if (!TELEGRAM_POST_URL.test(targetUrl)) return setError('errors.targetUrlInvalid');
    void sealNow('fetching', async () => ({ mode: 'witness', targetUrl }));
  }

  function sealFile() {
    setError(undefined);
    setLog([]);
    if (!file) return;
    const mediaType = mediaTypeOf(file);
    if (!(INTAKE_MEDIA_TYPES as readonly string[]).includes(mediaType)) {
      return setError('capture.file.badType');
    }
    if (file.size < 1 || file.size > INTAKE_MAX_BYTES) return setError('capture.file.badSize');
    // Only hash, size, type and platform leave this browser; the name is never read (inv. 14)
    void sealNow('hashing', async () => ({
      mode: 'intake',
      fileSha256: await sha256Hex(new Uint8Array(await file.arrayBuffer())),
      sizeBytes: file.size,
      mediaType,
      platform,
    }));
  }

  return (
    <Sheet>
      <DividerTabs
        tabs={[
          { id: 'x', label: t('capture.tabs.x') },
          { id: 'telegram', label: t('capture.tabs.telegram') },
          { id: 'file', label: t('capture.tabs.file') },
        ]}
        value={tab}
        onChange={setTab}
      />
      <h1>{t('pages.capture')}</h1>
      <p className="mono">{c.code}</p>

      <fieldset>
        <legend>{t('capture.under18')}</legend>
        <button
          type="button"
          aria-pressed={minor === true}
          onClick={() => setMinor(true)}
          style={{ marginRight: 'var(--space-1)' }}
        >
          {t('common.yes')}
        </button>
        <button type="button" aria-pressed={minor === false} onClick={() => setMinor(false)}>
          {t('common.no')}
        </button>
      </fieldset>

      {/* Under 18: nothing is captured, hashed, sent or stored (CLAUDE.md invariant 12) */}
      {minor === true && (
        <p role="alert" className="broken">
          ✕ {t('capture.under18Stop')}
        </p>
      )}

      {/* A public page: no client account is touched, so defer cases need no risk tick */}
      {minor === false && tab === 'telegram' && (
        <>
          <label>
            {t('capture.url')}
            <input
              type="url"
              value={url}
              placeholder="https://t.me/…/…"
              onChange={(e) => setUrl(e.target.value.trim())}
              disabled={running}
            />
          </label>
          <p>
            <button
              type="button"
              className="primary"
              disabled={running || !url}
              onClick={sealTelegram}
            >
              {t('capture.start')}
            </button>
          </p>
        </>
      )}

      {minor === false && tab === 'x' && (
        <>
          {c.recommendedMode === 'defer' && (
            <fieldset>
              <p className="caution">⚠ {t('newCase.caution')}</p>
              <label>
                <input
                  type="checkbox"
                  checked={understood}
                  onChange={(e) => setUnderstood(e.target.checked)}
                />{' '}
                {t('capture.understand')}
              </label>
            </fieldset>
          )}
          <details className="note" open={!window.tlsn}>
            <summary>{t('capture.kit.title')}</summary>
            <ol>
              {(t('capture.kit.steps', { returnObjects: true }) as string[]).map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <a className="button" href={EXTENSION_URL} target="_blank" rel="noreferrer">
              <PuzzlePieceIcon size={20} weight="light" aria-hidden />
              {t('capture.kit.download')}
            </a>
          </details>
          <label>
            {t('capture.url')}
            <input
              type="url"
              value={url}
              placeholder="https://x.com/…/status/…"
              onChange={(e) => setUrl(e.target.value.trim())}
              disabled={running}
            />
          </label>
          <p>
            <button
              type="button"
              className="primary"
              disabled={running || (c.recommendedMode === 'defer' && !understood)}
              onClick={() => void start()}
            >
              {t('capture.start')}
            </button>
          </p>
        </>
      )}

      {/* Intake touches no client account, so defer cases need no risk tick (SPEC §5.4) */}
      {minor === false && tab === 'file' && (
        <>
          <p className="muted">{t('capture.file.note')}</p>
          <label>
            {t('capture.file.choose')}
            <input
              type="file"
              accept={`${INTAKE_MEDIA_TYPES.join(',')},.zip`}
              onChange={(e) => setFile(e.target.files?.[0])}
              disabled={running}
            />
          </label>
          <label>
            {t('capture.file.platform')}
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as (typeof PLATFORMS)[number])}
              disabled={running}
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {t(`platforms.${p}`)}
                </option>
              ))}
            </select>
          </label>
          <p>
            <button
              type="button"
              className="primary"
              disabled={running || !file}
              onClick={sealFile}
            >
              {t('capture.file.seal')}
            </button>
          </p>
        </>
      )}

      {log.length > 0 && (
        <pre
          className="mono"
          aria-live="polite"
          style={{ borderTop: '1px solid var(--rule)', paddingTop: 'var(--space-1)' }}
        >
          {log.join(' … ')}
        </pre>
      )}
      {error && (
        <p role="alert" className="broken">
          ✕ {t(error)}
        </p>
      )}
      <Link to={`/cases/${c.id}`}>{t('common.backToCase')}</Link>
    </Sheet>
  );
}
