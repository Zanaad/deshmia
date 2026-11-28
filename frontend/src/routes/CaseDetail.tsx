// Case detail: capture rows with status words and "New capture" (SPEC §17.3 screen 4)
import { PlusIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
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
  SOURCES,
  type CaseDetailResponse,
  type CaptureStatus,
  type Country,
  type CreateClientCodeResponse,
  type FromHerItem,
  type SealResponse,
} from '@deshmia/shared/api-types';
import { sha256Hex } from '@deshmia/shared/canonical';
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

// Check one item she sent (SPEC §5.6): the content in place, and whether it is exactly what was
// sealed. The fingerprint is computed here, in the caseworker's browser, from what is shown
function CheckPanel({ c, u }: { c: CaseDetailResponse; u: FromHerItem }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { revalidate } = useRevalidator();
  const [content, setContent] = useState<
    { image: string } | { text: string } | { download: true } | undefined
  >();
  const [hash, setHash] = useState<string>();
  const [seal, setSeal] = useState<SealResponse>();
  const [busy, setBusy] = useState(false);
  const fileUrl = `${API}/cases/${c.id}/uploads/${u.id}/file`;

  useEffect(() => {
    let live = true;
    if (u.kind === 'link') {
      void sha256Hex(new TextEncoder().encode(u.url!) as Uint8Array<ArrayBuffer>).then(setHash);
      if (!u.openedAt) void api(`/cases/${c.id}/uploads/${u.id}`, { action: 'opened' });
    } else {
      void fetch(fileUrl, { credentials: 'include' }).then(async (res) => {
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (!live) return;
        setHash(await sha256Hex(bytes));
        if (u.mediaType?.startsWith('image/')) {
          // A data: URL: the console's CSP allows data: images, not blob:
          const reader = new FileReader();
          reader.onload = () => live && setContent({ image: String(reader.result) });
          reader.readAsDataURL(new Blob([bytes], { type: u.mediaType }));
        } else if (u.mediaType === 'text/plain') {
          setContent({ text: new TextDecoder().decode(bytes) });
        } else {
          setContent({ download: true }); // PDF and ZIP are opened outside the app
        }
      });
    }
    return () => {
      live = false;
    };
  }, [c.id, u.id, u.kind, u.url, u.mediaType, u.openedAt, fileUrl]);

  useEffect(() => {
    if (u.sealId) void api<SealResponse>(`/seals/${u.sealId}`).then(setSeal, () => undefined);
  }, [u.sealId]);

  const act = (body: object) =>
    void api(`/cases/${c.id}/uploads/${u.id}`, body).then(() => revalidate());
  const sealed = seal?.manifest.mode === 'intake' ? seal.manifest.fields.file_sha256 : undefined;
  const capturable = u.platform === 'x' || u.platform === 'telegram' || u.source === 'x';

  return (
    <section className="check-panel">
      <h3>
        {t(u.kind === 'file' ? 'caseDetail.fromHer.file' : 'caseDetail.fromHer.link')} ·{' '}
        <UtcTime iso={u.createdAt} />
      </h3>

      {u.kind === 'link' && (
        <dl className="record">
          <dt>{t('caseDetail.fromHer.website')}</dt>
          {/* The host alone, so a look-alike address stands out */}
          <dd>
            <strong className="mono">{new URL(u.url!).hostname}</strong>
          </dd>
          <dt>{t('caseDetail.fromHer.address')}</dt>
          <dd className="mono" style={{ overflowWrap: 'anywhere' }}>
            <a href={u.url!} target="_blank" rel="noreferrer noopener">
              {u.url}
            </a>
          </dd>
        </dl>
      )}
      {content && 'image' in content && (
        <img
          src={content.image}
          alt=""
          style={{ maxWidth: '100%', border: '1px solid var(--rule)' }}
        />
      )}
      {content && 'text' in content && (
        <pre className="mono" style={{ maxHeight: 400, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
          {content.text}
        </pre>
      )}
      {content && 'download' in content && (
        <p>
          <a className="button" href={fileUrl} download>
            {t('caseDetail.fromHer.download')} ({u.mediaType})
          </a>
        </p>
      )}
      {u.kind === 'file' && !content && <p className="muted">{t('caseDetail.fromHer.loading')}</p>}

      {/* Sealed: does what is shown match the sealed fingerprint? */}
      {u.sealId ? (
        seal &&
        hash && (
          <p className={hash === sealed ? 'intact' : 'broken'}>
            {hash === sealed
              ? `✓ ${t('caseDetail.fromHer.matches')}`
              : `✕ ${t('caseDetail.fromHer.mismatch')}`}{' '}
            · {t('caseDetail.fromHer.sealedAs', { protocolNo: seal.protocolNo })}{' '}
            <UtcTime iso={seal.tsaGenTime} seconds /> ·{' '}
            <Link to={`/seals/${u.sealId}`}>{t('caseDetail.openRecord')}</Link>
          </p>
        )
      ) : (
        <>
          <p className="caution">⚠ {t('caseDetail.fromHer.notSealed')}</p>
          <p className="muted">{t('caseDetail.fromHer.linkSealNote')}</p>
          <div className="actions">
            {capturable && (
              <button
                type="button"
                onClick={() => navigate(`/cases/${c.id}/capture?url=${encodeURIComponent(u.url!)}`)}
              >
                {t('caseDetail.fromHer.capture')}
              </button>
            )}
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void api(`/cases/${c.id}/uploads/${u.id}/seal`, {})
                  .then(() => revalidate())
                  .finally(() => setBusy(false));
              }}
            >
              {t('caseDetail.fromHer.sealLink')}
            </button>
          </div>
        </>
      )}

      {/* Organize: where it really comes from, then checked, then done */}
      <label>
        {t('caseDetail.fromHer.source')}
        <select
          value={u.source ?? ''}
          onChange={(e) => e.target.value && act({ action: 'source', source: e.target.value })}
        >
          <option value="">—</option>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {t(`platforms.${s}`)}
            </option>
          ))}
        </select>
      </label>
      <div className="actions">
        {!u.checkedAt && (
          <button type="button" onClick={() => act({ action: 'checked' })}>
            {t('caseDetail.fromHer.markChecked')}
          </button>
        )}
        {!u.doneAt && (
          <button type="button" onClick={() => act({ action: 'done' })}>
            {t('caseDetail.fromHer.markDone')}
          </button>
        )}
        <button
          type="button"
          onClick={() =>
            window.confirm(t('caseDetail.fromHer.confirmDelete')) && act({ action: 'delete' })
          }
        >
          {t('caseDetail.fromHer.delete')}
        </button>
      </div>
    </section>
  );
}

// What she sent (SPEC §5.6): new → checked → done. The caseworker checks, seals and organizes
function FromHer({ c }: { c: CaseDetailResponse }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<string>();
  if (c.fromHer.length === 0) return null;
  const item = c.fromHer.find((u) => u.id === open);
  const state = (u: FromHerItem) =>
    u.doneAt
      ? { word: 'done', className: 'intact', glyph: '✓' }
      : u.checkedAt
        ? { word: 'checked', className: '', glyph: '•' }
        : { word: 'new', className: 'caution', glyph: '…' };
  return (
    <section>
      <h2>{t('caseDetail.fromHer.title')}</h2>
      <Ledger
        head={[t('caseDetail.date'), t('caseDetail.mode'), t('caseDetail.status'), '']}
        rows={c.fromHer.map((u) => ({
          key: u.id,
          cells: [
            <UtcTime iso={u.createdAt} />,
            <span className="stack">
              <span>
                {t(u.kind === 'file' ? 'caseDetail.fromHer.file' : 'caseDetail.fromHer.link')}
                {u.source && ` · ${t(`platforms.${u.source}`)}`}
              </span>
              <span className="muted mono clip">
                {u.kind === 'file' ? u.mediaType : new URL(u.url!).hostname}
              </span>
            </span>,
            <span className="stack">
              <span className={`tag ${state(u).className}`}>
                {state(u).glyph} {t(`caseDetail.fromHer.${state(u).word}`)}
              </span>
              <span className="muted">
                {u.sealId
                  ? `✓ ${t('caseDetail.fromHer.sealed')}`
                  : t('caseDetail.fromHer.notSealedShort')}
              </span>
            </span>,
            <button type="button" onClick={() => setOpen(open === u.id ? undefined : u.id)}>
              {t(open === u.id ? 'caseDetail.fromHer.close' : 'caseDetail.fromHer.check')}
            </button>,
          ],
        }))}
      />
      {item && <CheckPanel key={item.id} c={c} u={item} />}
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
