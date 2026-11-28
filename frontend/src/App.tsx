// Router: the verify host renders only /verify; console routes are lazy-loaded (SPEC §17.1)
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  createBrowserRouter,
  Link,
  Outlet,
  RouterProvider,
  useLocation,
  useRouteError,
} from 'react-router';
import type { MeResponse } from '@deshmia/shared/api-types';
import { api, ApiError } from './api.ts';
import { QuickExit } from './components/QuickExit.tsx';
import { Sheet } from './components/Sheet.tsx';
import { applyLang, LANGS, type Lang } from './i18n/index.ts';
import { Verify } from './routes/Verify.tsx';

function ConsoleLayout() {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const [lang, setLang] = useState(i18n.language as Lang);
  const [me, setMe] = useState<MeResponse>();
  // Signed-out pages must not trigger the 401 redirect
  const signedOut = pathname === '/login' || pathname === '/invite';
  useEffect(() => {
    if (!signedOut) void api<MeResponse>('/auth/me').then(setMe, () => undefined);
  }, [signedOut]);

  function switchTo(code: Lang) {
    applyLang(code);
    setLang(code);
    try {
      localStorage.setItem('lang', code);
    } catch {
      // storage blocked: the choice lasts for this page only
    }
  }

  return (
    <>
      <header
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-1)',
          maxWidth: 760,
          margin: 'var(--space-2) auto 0',
        }}
      >
        <Link
          to="/"
          style={{
            fontFamily: 'var(--font-serif)',
            fontWeight: 600,
            color: 'var(--ink)',
            textDecoration: 'none',
            marginRight: 'auto',
          }}
        >
          Dëshmia
        </Link>
        {me && !signedOut && (
          <nav aria-label={t('console.account')} style={{ display: 'flex', gap: 'var(--space-1)' }}>
            {me.role === 'admin' && <Link to="/staff">{t('pages.staff')}</Link>}
            <Link to="/password">{t('pages.password')}</Link>
            <button
              type="button"
              onClick={() => void api('/auth/logout', {}).then(() => location.replace('/login'))}
            >
              {t('console.signOut')}
            </button>
          </nav>
        )}
        <nav aria-label={t('console.language')}>
          {LANGS.map((code) => (
            <button
              key={code}
              type="button"
              aria-pressed={lang === code}
              onClick={() => switchTo(code)}
              style={{ fontWeight: lang === code ? 600 : 400, marginRight: 4 }}
            >
              {code.toUpperCase()}
            </button>
          ))}
        </nav>
        <QuickExit autoLock={!signedOut} />
      </header>
      <Outlet />
    </>
  );
}

function RouteError() {
  const { t } = useTranslation();
  const error = useRouteError();
  return (
    <Sheet>
      <p role="alert" className="broken">
        ✕ {t(error instanceof ApiError ? error.messageKey : 'errors.internal')}
      </p>
      <Link to="/">{t('console.home')}</Link>
    </Sheet>
  );
}

const verifyHost = location.origin === import.meta.env.VITE_VERIFY_ORIGIN;

const router = createBrowserRouter(
  verifyHost
    ? [{ path: '*', element: <Verify /> }]
    : [
        { path: '/verify', element: <Verify /> },
        {
          element: <ConsoleLayout />,
          errorElement: <RouteError />,
          HydrateFallback: () => null,
          children: [
            { path: '/login', lazy: () => import('./routes/Login.tsx') },
            { path: '/invite', lazy: () => import('./routes/Invite.tsx') },
            { path: '/password', lazy: () => import('./routes/Password.tsx') },
            { path: '/staff', lazy: () => import('./routes/Staff.tsx') },
            { path: '/', lazy: () => import('./routes/Register.tsx') },
            { path: '/cases/new', lazy: () => import('./routes/NewCase.tsx') },
            { path: '/cases/:id', lazy: () => import('./routes/CaseDetail.tsx') },
            { path: '/cases/:id/capture', lazy: () => import('./routes/Capture.tsx') },
            { path: '/seals/:id', lazy: () => import('./routes/Seal.tsx') },
          ],
        },
      ],
);

export function App() {
  return <RouterProvider router={router} />;
}
