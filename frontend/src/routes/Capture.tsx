// Capture: under-18 question, risk tick on defer, X / Telegram tabs, live log (SPEC §5.1, §17.3 screen 5)
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLoaderData, useNavigate, type LoaderFunctionArgs } from 'react-router';
import {
  messageKey,
  X_POST_URL,
  type CaptureStatusResponse,
  type CaseDetailResponse,
  type CreateMpcTlsCaptureResponse,
} from '@deshmia/shared/api-types';
import { api, ApiError } from '../api.ts';
import { runPlugin } from '../capture/runPlugin.ts';
import { DividerTabs } from '../components/DividerTabs.tsx';
import { Sheet } from '../components/Sheet.tsx';

export const loader = ({ params }: LoaderFunctionArgs) =>
  api<CaseDetailResponse>(`/cases/${params.id}`);

const POLL_MS = 1500; // SPEC §5.1 step 8
const MAX_MS = 12 * 60_000;

export function Component() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const c = useLoaderData() as CaseDetailResponse;
  const [minor, setMinor] = useState<boolean>();
  const [understood, setUnderstood] = useState(false);
  const [tab, setTab] = useState<'x' | 'telegram'>('x');
  const [url, setUrl] = useState('');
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
      return fail(
        err instanceof ApiError
          ? err.status === 501
            ? 'capture.notAvailable'
            : err.messageKey
          : 'errors.internal',
      );
    }
    say('proving');

    const startedAt = Date.now();
    const timer = window.setInterval(async () => {
      if (Date.now() - startedAt > MAX_MS) return fail('capture.timeout');
      const status = await api<CaptureStatusResponse>(`/captures/${capture.captureId}`).catch(
        () => undefined,
      );
      if (!status || status.status === 'pending') return; // a failed poll is retried on the next tick
      stopPolling.current?.();
      if (status.status === 'sealed') {
        say('received');
        say('sealed');
        navigate(`/seals/${status.sealId}`);
      } else {
        fail(status.rejectReason ? messageKey(status.rejectReason) : `capture.${status.status}`);
      }
    }, POLL_MS);
    stopPolling.current = () => window.clearInterval(timer);

    runPlugin(capture, url).catch(() => {
      fail('capture.pluginFailed');
      // The plugin's message is not sent: it can quote page content (invariant 4)
      void api(`/captures/${capture.captureId}/abandon`, { reason: 'plugin error' }).catch(
        () => undefined,
      );
    });
  }

  return (
    <Sheet>
      <DividerTabs
        tabs={[
          { id: 'x', label: t('capture.tabs.x') },
          { id: 'telegram', label: t('capture.tabs.telegram') },
        ]}
        value={tab}
        onChange={setTab}
      />
      <h1>{t('pages.capture')}</h1>
      <p className="mono">{c.code}</p>

      <fieldset>
        <legend style={{ padding: 0 }}>{t('capture.under18')}</legend>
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

      {/* Under 18: nothing is captured, sent or stored (CLAUDE.md invariant 12) */}
      {minor === true && (
        <p role="alert" className="broken">
          ✕ {t('capture.under18Stop')}
        </p>
      )}

      {minor === false && tab === 'telegram' && (
        <p className="muted">{t('capture.telegramLater')}</p>
      )}

      {minor === false && tab === 'x' && (
        <>
          {c.recommendedMode === 'defer' && (
            <fieldset>
              <p className="caution">⚠ {t('newCase.caution')}</p>
              <label style={{ fontSize: 15 }}>
                <input
                  type="checkbox"
                  checked={understood}
                  onChange={(e) => setUnderstood(e.target.checked)}
                />{' '}
                {t('capture.understand')}
              </label>
            </fieldset>
          )}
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
          {log.length > 0 && (
            <pre
              className="mono"
              aria-live="polite"
              style={{ borderTop: '1px solid var(--rule)', paddingTop: 'var(--space-1)' }}
            >
              {log.join(' … ')}
            </pre>
          )}
        </>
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
