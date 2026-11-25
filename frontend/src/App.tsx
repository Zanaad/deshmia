// Router: the verify host renders only /verify; console routes are lazy-loaded (SPEC §17.1)
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  createBrowserRouter,
  Link,
  Outlet,
  RouterProvider,
  useLocation,
  useRouteError,
} from 'react-router';
import { ApiError } from './api.ts';
import { QuickExit } from './components/QuickExit.tsx';
import { Sheet } from './components/Sheet.tsx';
import { LANGS, type Lang } from './i18n/index.ts';
import { Verify } from './routes/Verify.tsx';

function ConsoleLayout() {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const [lang, setLang] = useState(i18n.language as Lang);

  function switchTo(code: Lang) {
    void i18n.changeLanguage(code);
    document.documentElement.lang = code;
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
        <QuickExit autoLock={pathname !== '/login'} />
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
