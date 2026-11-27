// Case detail: capture rows with status words and "New capture" (SPEC §17.3 screen 4)
import { PlusIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { Link, useLoaderData, useNavigate, type LoaderFunctionArgs } from 'react-router';
import { messageKey, type CaseDetailResponse, type CaptureStatus } from '@deshmia/shared/api-types';
import { api } from '../api.ts';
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
              <span className="mono" style={{ overflowWrap: 'anywhere' }}>
                {/* intake: urn:sha256:<hex> -> "File · " + the first 16 hex */}
                {p.mode === 'intake'
                  ? `${t('caseDetail.file')} · ${p.targetUrl.slice(11, 27)}`
                  : p.targetUrl}
              </span>,
              <span className={LOOK[p.status].className}>
                {LOOK[p.status].glyph} {t(`caseDetail.statuses.${p.status}`)}
                {p.rejectReason && <> · {t(messageKey(p.rejectReason))}</>}
                {p.sealId && (
                  <>
                    {' · '}
                    <Link to={`/seals/${p.sealId}`}>{t('caseDetail.openRecord')}</Link>
                  </>
                )}
              </span>,
            ],
          }))}
        />
      )}
    </Sheet>
  );
}
