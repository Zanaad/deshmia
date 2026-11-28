// Case register: a ledger of cases and "New case" (SPEC §17.3 screen 2)
import { PlusIcon } from '@phosphor-icons/react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLoaderData, useNavigate } from 'react-router';
import type { CaseListResponse, FindPackResponse } from '@deshmia/shared/api-types';
import { api, ApiError } from '../api.ts';
import { UtcTime } from '../components/HashText.tsx';
import { Ledger } from '../components/Ledger.tsx';
import { Sheet } from '../components/Sheet.tsx';

export const loader = () => api<CaseListResponse>('/cases');

export function Component() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { cases } = useLoaderData() as CaseListResponse;
  const [error, setError] = useState<string>();

  // She reads her pack number out on the phone (SPEC §5.5); spaces and case don't matter
  async function findPack(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get('pack'));
    const pack = typed
      .replace(/[\s-]/g, '')
      .toUpperCase()
      .replace(/^(.{4})/, '$1-');
    setError(undefined);
    try {
      navigate(`/cases/${(await api<FindPackResponse>('/packs/find', { pack })).caseId}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.messageKey : 'errors.internal');
    }
  }
  return (
    <Sheet>
      <h1>{t('pages.register')}</h1>
      <p>
        <button type="button" className="primary" onClick={() => navigate('/cases/new')}>
          <PlusIcon size={20} weight="light" aria-hidden />
          {t('register.newCase')}
        </button>
      </p>
      <form className="actions find-pack" onSubmit={(e) => void findPack(e)}>
        <label>
          {t('register.packLabel')}
          <input
            name="pack"
            type="text"
            className="mono"
            required
            autoComplete="off"
            placeholder="7Q4K-92PD"
          />
        </label>
        <button type="submit">{t('register.findPack')}</button>
      </form>
      {error && (
        <p role="alert" className="broken">
          ✕ {t(error)}
        </p>
      )}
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
              <span className="stack">
                <Link to={`/cases/${c.id}`} className="mono">
                  {c.code}
                </Link>
                {c.fromPack && <span className="tag">{t('register.fromPack')}</span>}
              </span>,
              c.sealCount,
              c.lastSealAt ? <UtcTime iso={c.lastSealAt} /> : '—',
            ],
          }))}
        />
      )}
    </Sheet>
  );
}
