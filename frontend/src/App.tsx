// Router: the verify host renders only /verify; console routes are lazy-loaded (SPEC §17.1)
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { UserCircleIcon } from '@phosphor-icons/react';
import {
  createBrowserRouter,
  Link,
  NavLink,
  Outlet,
  RouterProvider,
  useLocation,
  useRouteError,
} from 'react-router';
import type { AlertsResponse, MeResponse } from '@deshmia/shared/api-types';
import { api, ApiError } from './api.ts';
import { LangMenu, Menu } from './components/Menu.tsx';
import { QuickExit } from './components/QuickExit.tsx';
import { Sheet } from './components/Sheet.tsx';
import { chooseLang, type Lang } from './i18n/index.ts';
import { Verify } from './routes/Verify.tsx';

// Her danger alerts (SPEC §5.6) on every staff screen, checked every 15 s. The location is shown as
// text and a geo: link for the device's own map app; it is never sent to a map website
const ALERT_POLL_MS = 15_000;
function DangerAlerts() {
  const { t } = useTranslation();
  const [alerts, setAlerts] = useState<AlertsResponse['alerts']>([]);
  const load = () =>
    void api<AlertsResponse>('/alerts').then(
      (r) => setAlerts(r.alerts.filter((a) => !a.seenAt)),
      () => undefined,
    );
  useEffect(() => {
    load();
    const timer = window.setInterval(load, ALERT_POLL_MS);
    return () => window.clearInterval(timer);
  }, []);
  if (alerts.length === 0) return null;
  return (
    <div role="alert" className="danger-alerts">
      {alerts.map((a) => (
        <p key={a.id}>
          <strong>⚠ {t('alerts.title')}</strong> ·{' '}
          <Link to={`/cases/${a.caseId}`} className="mono">
            {a.caseCode}
          </Link>{' '}
          · {a.createdAt.slice(11, 16)} UTC ·{' '}
          {a.location ? (
            <>
              <a href={`geo:${a.location.lat},${a.location.lng}`} className="mono">
                {a.location.lat.toFixed(5)}, {a.location.lng.toFixed(5)}
              </a>{' '}
              (± {Math.round(a.location.accuracy)} m)
            </>
          ) : (
            t('alerts.noLocation')
          )}{' '}
          <button type="button" onClick={() => void api(`/alerts/${a.id}/seen`, {}).then(load)}>
            {t('alerts.seen')}
          </button>
        </p>
      ))}
    </div>
  );
}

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
    chooseLang(code);
    setLang(code);
  }

  return (
    <>
      <header className="header">
        <div className="header-inner">
          <Link to="/" className="brand">
            Dëshmia
          </Link>
          {me && !signedOut && (
            <nav aria-label={t('console.account')} className="header-nav">
              <NavLink to="/" end>
                {t('console.home')}
              </NavLink>
              {me.role === 'admin' && <NavLink to="/staff">{t('pages.staff')}</NavLink>}
            </nav>
          )}
          <div className="header-tools">
            <LangMenu lang={lang} onChange={switchTo} />
            {me && !signedOut && (
              <Menu
                label={t('console.account')}
                summary={<UserCircleIcon size={24} weight="light" aria-hidden />}
              >
                <p className="menu-note">{t('console.signedInAs', { username: me.username })}</p>
                <Link to="/password">{t('pages.account')}</Link>
                <Link to="/guide">{t('pages.guide')}</Link>
              </Menu>
            )}
            {!signedOut && <QuickExit console />}
          </div>
        </div>
      </header>
      {/* Not before the first password change: every staff request is refused until then */}
      {me && !signedOut && pathname !== '/password' && <DangerAlerts />}
      <Outlet />
    </>
  );
}

// The public verifier: the name and a language choice, nothing else (SPEC §15)
function VerifyLayout() {
  const { i18n } = useTranslation();
  const [lang, setLang] = useState(i18n.language as Lang);
  return (
    <>
      <header className="header">
        <div className="header-inner">
          <span className="brand">Dëshmia</span>
          <div className="header-tools">
            <LangMenu
              lang={lang}
              onChange={(code) => {
                chooseLang(code);
                setLang(code);
              }}
            />
          </div>
        </div>
      </header>
      <Verify />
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
    ? [{ path: '*', element: <VerifyLayout /> }]
    : [
        { path: '/verify', element: <VerifyLayout /> },
        {
          element: <ConsoleLayout />,
          errorElement: <RouteError />,
          HydrateFallback: () => null,
          children: [
            { path: '/login', lazy: () => import('./routes/Login.tsx') },
            { path: '/invite', lazy: () => import('./routes/Invite.tsx') },
            { path: '/password', lazy: () => import('./routes/Password.tsx') },
            { path: '/staff', lazy: () => import('./routes/Staff.tsx') },
            { path: '/guide', lazy: () => import('./routes/Guide.tsx') },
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
