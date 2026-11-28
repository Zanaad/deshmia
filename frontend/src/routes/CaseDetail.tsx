// Case detail: capture rows with status words and "New capture" (SPEC §17.3 screen 4)
import { PlusIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Link,
  useLoaderData,
  useNavigate,
  useRevalidator,
  type LoaderFunctionArgs,
} from 'react-router';
import {
  COUNTRIES,
  EMERGENCY_NUMBERS,
  messageKey,
  type CaseDetailResponse,
  type CaptureStatus,
  type Country,
  type CreateClientCodeResponse,
} from '@deshmia/shared/api-types';
import { API, api, ApiError } from '../api.ts';
import { UtcTime } from '../components/HashText.tsx';
import { Ledger } from '../components/Ledger.tsx';
import { Sheet } from '../components/Sheet.tsx';

export const loader = ({ params }: LoaderFunctionArgs) =>
  api<CaseDetailResponse>(`/cases/${params.id}`);

// States always pair a word with a glyph (SPEC §17.2)
const LOOK: Record<CaptureStatus, { glyph: string; className?: string }> = {
  sealed: { glyph: '✓', className: 'intact' },
  rejected: { glyph: '✕', className: 'broken' },
  pending: { glyph: '…', className: 'muted' },
  expired: { glyph: '–', className: 'muted' },
  abandoned: { glyph: '–', className: 'muted' },
};

// Her access (SPEC §5.5): the code is shown once, here, to be given to her in person
function ClientAccessPanel({ c }: { c: CaseDetailResponse }) {
  const { t } = useTranslation();
  const { revalidate } = useRevalidator();
  const [code, setCode] = useState<string>();
  const [error, setError] = useState<string>();
  const { status, createdAt, downloadsAllowed } = c.clientAccess;

  async function act(run: () => Promise<unknown>) {
    setError(undefined);
    try {
      await run();
      await revalidate();
    } catch (err) {
      setError(err instanceof ApiError ? err.messageKey : 'errors.internal');
    }
  }

  return (
    <section>
      <h2>{t('caseDetail.client.title')}</h2>
      <p className={status === 'locked' ? 'caution' : 'muted'}>
        {status === 'none' && t('caseDetail.client.none')}
        {status === 'active' &&
          t('caseDetail.client.active', { date: createdAt!.slice(0, 16).replace('T', ' ') })}
        {status === 'locked' && `⚠ ${t('caseDetail.client.locked')}`}
      </p>
      {code && (
        <p role="status">
          {t('caseDetail.client.shown')}
          <br />
          <strong className="mono" style={{ fontSize: 22, letterSpacing: 1 }}>
            {code}
          </strong>
          <br />
          <span className="muted">
            {t('caseDetail.client.where', { url: `${import.meta.env.VITE_SAFE_ORIGIN}/k` })}
          </span>
        </p>
      )}
      <div className="actions">
        <button
          type="button"
          onClick={() =>
            void act(async () =>
              setCode((await api<CreateClientCodeResponse>(`/cases/${c.id}/client-code`, {})).code),
            )
          }
        >
          {t(status === 'none' ? 'caseDetail.client.create' : 'caseDetail.client.replace')}
        </button>
        {status !== 'none' && (
          <button
            type="button"
            onClick={() =>
              void act(async () => {
                setCode(undefined);
                await api(`/cases/${c.id}/client-code/cancel`, {});
              })
            }
          >
            {t('caseDetail.client.cancel')}
          </button>
        )}
      </div>
      <label>
        <input
          type="checkbox"
          checked={downloadsAllowed}
          onChange={(e) =>
            void act(() => api(`/cases/${c.id}/client-downloads`, { allowed: e.target.checked }))
          }
        />{' '}
        {t('caseDetail.client.downloads')}
      </label>
      {c.recommendedMode === 'defer' && (
        <p className="caution">⚠ {t('caseDetail.client.deferNote')}</p>
      )}
      {error && (
        <p role="alert" className="broken">
          ✕ {t(error)}
        </p>
      )}
    </section>
  );
}

// Under 18 and her country (SPEC §5.6): the danger button dials that country's number
function CaseSettings({ c }: { c: CaseDetailResponse }) {
  const { t } = useTranslation();
  const { revalidate } = useRevalidator();
  const save = (under18: boolean, country: Country | null) =>
    void api(`/cases/${c.id}/settings`, { under18, country }).then(() => revalidate());
  return (
    <section>
      <h2>{t('caseDetail.settings.title')}</h2>
      <label>
        <input
          type="checkbox"
          checked={c.under18}
          onChange={(e) => save(e.target.checked, c.country)}
        />{' '}
        {t('caseDetail.settings.under18')}
      </label>
      {c.under18 && <p className="caution">⚠ {t('caseDetail.settings.under18Note')}</p>}
      <label>
        {t('caseDetail.settings.country')}
        <select
          value={c.country ?? ''}
          onChange={(e) => save(c.under18, (e.target.value || null) as Country | null)}
        >
          <option value="">—</option>
          {COUNTRIES.map((code) => (
            <option key={code} value={code}>
              {t(`countries.${code}`)}
            </option>
          ))}
        </select>
      </label>
      {(!c.country || !EMERGENCY_NUMBERS[c.country]) && (
        <p className="caution">⚠ {t('caseDetail.settings.numberToConfirm')}</p>
      )}
    </section>
  );
}

// What she sent (SPEC §5.6): files are sealed already; links wait to be captured
function FromHer({ c }: { c: CaseDetailResponse }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { revalidate } = useRevalidator();
  const act = (id: string, action: 'opened' | 'done' | 'delete') =>
    void api(`/cases/${c.id}/uploads/${id}`, { action }).then(() => revalidate());
  if (c.fromHer.length === 0) return null;
  return (
    <section>
      <h2>{t('caseDetail.fromHer.title')}</h2>
      <Ledger
        head={[t('caseDetail.date'), t('caseDetail.mode'), t('caseDetail.target'), '']}
        rows={c.fromHer.map((u) => ({
          key: u.id,
          cells: [
            <span className="stack">
              <UtcTime iso={u.createdAt} />
              {!u.openedAt && <span className="tag caution">{t('caseDetail.fromHer.new')}</span>}
              {u.doneAt && <span className="tag intact">✓ {t('caseDetail.fromHer.done')}</span>}
            </span>,
            u.kind === 'file'
              ? `${t('caseDetail.fromHer.file')} · ${u.mediaType}`
              : `${t('caseDetail.fromHer.link')} · ${t(`linkPlatforms.${u.platform}`)}`,
            u.kind === 'file' ? (
              <a
                href={`${API}/cases/${c.id}/uploads/${u.id}/file`}
                target="_blank"
                rel="noreferrer"
                onClick={() => setTimeout(revalidate, 500)}
              >
                {t('caseDetail.fromHer.view')}
              </a>
            ) : (
              <span className="mono clip" title={u.url ?? ''}>
                {u.url}
              </span>
            ),
            <span className="stack">
              {u.sealId && <Link to={`/seals/${u.sealId}`}>{t('caseDetail.openRecord')}</Link>}
              {/* X and public Telegram links are captured with proof; others stay noted links */}
              {u.kind === 'link' && (u.platform === 'x' || u.platform === 'telegram') && (
                <button
                  type="button"
                  onClick={() => {
                    act(u.id, 'opened');
                    navigate(`/cases/${c.id}/capture?url=${encodeURIComponent(u.url!)}`);
                  }}
                >
                  {t('caseDetail.fromHer.capture')}
                </button>
              )}
              {!u.doneAt && (
                <button type="button" onClick={() => act(u.id, 'done')}>
                  {t('caseDetail.fromHer.markDone')}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  window.confirm(t('caseDetail.fromHer.confirmDelete')) && act(u.id, 'delete')
                }
              >
                {t('caseDetail.fromHer.delete')}
              </button>
            </span>,
          ],
        }))}
      />
    </section>
  );
}

export function Component() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const c = useLoaderData() as CaseDetailResponse;
  return (
    <Sheet>
      <h1 className="mono">{c.code}</h1>
      {c.recommendedMode === 'defer' && <p className="caution">⚠ {t('newCase.caution')}</p>}
      <p>
        <button
          type="button"
          className="primary"
          onClick={() => navigate(`/cases/${c.id}/capture`)}
        >
          <PlusIcon size={20} weight="light" aria-hidden />
          {t('caseDetail.newCapture')}
        </button>
      </p>
      {c.captures.length === 0 ? (
        <p className="muted">{t('caseDetail.empty')}</p>
      ) : (
        <Ledger
          head={[
            t('caseDetail.date'),
            t('caseDetail.mode'),
            t('caseDetail.target'),
            t('caseDetail.status'),
          ]}
          rows={c.captures.map((p) => ({
            key: p.id,
            cells: [
              <UtcTime iso={p.createdAt} />,
              t(`caseDetail.modes.${p.mode}`),
              <span className="mono clip" title={p.targetUrl}>
                {/* intake: urn:sha256:<hex> -> "File · " + the first 16 hex */}
                {p.mode === 'intake'
                  ? `${t('caseDetail.file')} · ${p.targetUrl.slice(11, 27)}`
                  : p.targetUrl}
              </span>,
              <span className={`stack ${LOOK[p.status].className ?? ''}`}>
                <span className="tag">
                  {LOOK[p.status].glyph} {t(`caseDetail.statuses.${p.status}`)}
                </span>
                {p.rejectReason && <span>{t(messageKey(p.rejectReason))}</span>}
                {p.sealId && <Link to={`/seals/${p.sealId}`}>{t('caseDetail.openRecord')}</Link>}
              </span>,
            ],
          }))}
        />
      )}
      <FromHer c={c} />
      <ClientAccessPanel c={c} />
      <CaseSettings c={c} />
    </Sheet>
  );
}
