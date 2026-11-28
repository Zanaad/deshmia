// Account: who you are and the password form; also the forced first step for the admin from .env
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLoaderData, useNavigate } from 'react-router';
import type { MeResponse } from '@deshmia/shared/api-types';
import { api, ApiError } from '../api.ts';
import { UtcTime } from '../components/HashText.tsx';
import { Sheet } from '../components/Sheet.tsx';

export const loader = () => api<MeResponse>('/auth/me');

export function Component() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const me = useLoaderData() as MeResponse;
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = String(form.get('next'));
    if (next.length < 12) return setError('account.tooShort');
    if (next !== form.get('repeat')) return setError('account.differ');
    setBusy(true);
    try {
      await api('/auth/password', { current: form.get('current'), next });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.messageKey : 'errors.internal');
      setBusy(false);
    }
  }

  return (
    <Sheet narrow>
      <h1>{t('pages.account')}</h1>
      <dl className="record">
        <dt>{t('login.username')}</dt>
        <dd className="mono">{me.username}</dd>
        <dt>{t('staff.role')}</dt>
        <dd>{t(`staff.roles.${me.role}`)}</dd>
        <dt>{t('staff.since')}</dt>
        <dd>
          <UtcTime iso={me.createdAt} />
        </dd>
      </dl>
      <h2>{t('pages.password')}</h2>
      <p className="muted">{t('account.passwordNote')}</p>
      <form onSubmit={(e) => void submit(e)} className="form">
        <label>
          {t('account.current')}
          <input name="current" type="password" autoComplete="current-password" required />
        </label>
        <label>
          {t('account.new')}
          <input name="next" type="password" autoComplete="new-password" required />
        </label>
        <label>
          {t('account.repeat')}
          <input name="repeat" type="password" autoComplete="new-password" required />
        </label>
        {error && (
          <p role="alert" className="broken">
            ✕ {t(error)}
          </p>
        )}
        <div>
          <button type="submit" className="primary" disabled={busy}>
            {t('account.save')}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
