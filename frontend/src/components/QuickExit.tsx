// Double-Esc quick exit: Close on the safe page and her pages, Sign out in the console, plus idle locks (SPEC §17.2, §5.5)
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { API, api } from '../api.ts';

const IDLE_MS = 5 * 60_000;
const CLIENT_IDLE_MS = 15 * 60_000; // her session's server-side idle limit (SPEC §5.5)

// replace(), not assign(): Back must not return to this page
function leave() {
  sessionStorage.clear();
  location.replace(String(import.meta.env.VITE_QUICK_EXIT_URL));
}

// Staff: the case is hidden and protected at once; the sign-in page shows no case data
function signOut() {
  sessionStorage.clear();
  void api('/auth/logout', {})
    .catch(() => undefined)
    .finally(() => location.replace('/login'));
}

// Her pages: the sign-out request survives the page leaving (keepalive), then the neutral exit
function clientLeave() {
  void fetch(`${API}/client/logout`, { method: 'POST', credentials: 'include', keepalive: true });
  leave();
}

export function QuickExit({
  console = false,
  client = false,
}: {
  console?: boolean;
  client?: boolean;
}) {
  const { t } = useTranslation();
  const exit = console ? signOut : client ? clientLeave : leave;

  useEffect(() => {
    let lastEsc = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (e.timeStamp - lastEsc < 1000) exit();
      lastEsc = e.timeStamp;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exit]);

  useEffect(() => {
    if (!console && !client) return;
    let timer = 0;
    const reset = () => {
      clearTimeout(timer);
      timer = window.setTimeout(exit, client ? CLIENT_IDLE_MS : IDLE_MS);
    };
    const events = ['pointerdown', 'pointermove', 'keydown', 'scroll'];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [console, client, exit]);

  return (
    <button type="button" onClick={exit}>
      {t(console ? 'console.signOut' : 'quickExit.close')}
    </button>
  );
}
