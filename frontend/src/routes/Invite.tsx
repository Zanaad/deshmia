// Join by invite link: /invite#<token>; the fragment is never sent to any server
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../api.ts';
import { Sheet } from '../components/Sheet.tsx';

export function Component() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const token = location.hash.slice(1);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (password.length < 12) return setError('account.tooShort');
    if (password !== form.get('repeat')) return setError('account.differ');
    setBusy(true);
    try {
      await api('/invites/accept', { token, username: form.get('username'), password });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.messageKey : 'errors.internal');
      setBusy(false);
    }
  }

  return (
    <Sheet narrow>
      <h1>{t('pages.invite')}</h1>
      <p className="muted">{t('account.inviteNote')}</p>
      <form onSubmit={(e) => void submit(e)} className="form">
        <label>
          {t('login.username')}
          <input
            name="username"
            type="text"
            autoComplete="username"
            pattern="[a-z0-9._\-]{3,32}"
            title={t('account.usernameRule')}
            required
          />
        </label>
        <label>
          {t('account.new')}
          <input name="password" type="password" autoComplete="new-password" required />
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
          <button type="submit" className="primary" disabled={busy || !token}>
            {t('account.join')}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
