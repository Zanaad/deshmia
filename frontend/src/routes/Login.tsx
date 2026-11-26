// Login: username, password, one button (SPEC §17.3 screen 1)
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

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      await api('/auth/login', { username: form.get('username'), password: form.get('password') });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.messageKey : 'errors.internal');
      setBusy(false);
    }
  }

  return (
    <Sheet>
      <h1>{t('pages.login')}</h1>
      <form
        onSubmit={(e) => void submit(e)}
        style={{
          display: 'grid',
          gap: 'var(--space-2)',
          maxWidth: 320,
          marginTop: 'var(--space-3)',
        }}
      >
        <label>
          {t('login.username')}
          <input name="username" type="text" autoComplete="username" required />
        </label>
        <label>
          {t('login.password')}
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && (
          <p role="alert" className="broken">
            ✕ {t(error)}
          </p>
        )}
        <div>
          <button type="submit" className="primary" disabled={busy}>
            {t('login.submit')}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
