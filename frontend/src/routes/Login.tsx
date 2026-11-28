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
    <Sheet narrow>
      {/* A small seal: the app's mark, drawn like the stamp */}
      <svg width="56" height="56" viewBox="0 0 56 56" aria-hidden style={{ color: 'var(--stamp)' }}>
        <circle cx="28" cy="28" r="26" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="28" cy="28" r="21" fill="none" stroke="currentColor" strokeWidth="0.75" />
        <text
          x="28"
          y="36"
          textAnchor="middle"
          fill="currentColor"
          fontFamily="var(--font-serif)"
          fontSize="24"
          fontWeight="600"
        >
          D
        </text>
      </svg>
      <h1 style={{ marginTop: 'var(--space-2)' }}>{t('pages.login')}</h1>
      <p className="muted">{t('login.subtitle')}</p>
      <form onSubmit={(e) => void submit(e)} className="form">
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
