// Case register: a ledger of cases and "New case" (SPEC §17.3 screen 2)
import { PlusIcon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { Link, useLoaderData, useNavigate } from 'react-router';
import type { CaseListResponse } from '@deshmia/shared/api-types';
import { api } from '../api.ts';
import { UtcTime } from '../components/HashText.tsx';
import { Ledger } from '../components/Ledger.tsx';
import { Sheet } from '../components/Sheet.tsx';

export const loader = () => api<CaseListResponse>('/cases');

export function Component() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { cases } = useLoaderData() as CaseListResponse;
  return (
    <Sheet>
      <h1>{t('pages.register')}</h1>
      <p>
        <button type="button" className="primary" onClick={() => navigate('/cases/new')}>
          <PlusIcon size={20} weight="light" aria-hidden />
          {t('register.newCase')}
        </button>
      </p>
      {cases.length === 0 ? (
        <p className="muted">{t('register.empty')}</p>
      ) : (
        <Ledger
          head={[
            t('register.lastProtocolNo'),
            t('register.code'),
            t('register.records'),
            t('register.lastSealAt'),
          ]}
          rows={cases.map((c) => ({
            key: c.id,
            cells: [
              <span className="mono">{c.lastProtocolNo ?? '—'}</span>,
              <Link to={`/cases/${c.id}`} className="mono">
                {c.code}
              </Link>,
              c.sealCount,
              c.lastSealAt ? <UtcTime iso={c.lastSealAt} /> : '—',
            ],
          }))}
        />
      )}
    </Sheet>
  );
}
