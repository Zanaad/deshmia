// The console's quick exit: Sign out, Esc twice, or 5 idle minutes (SPEC §17.2)
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../api.ts';

const IDLE_MS = 5 * 60_000;

// Staff: the case is hidden and protected at once; the sign-in page shows no case data
function signOut() {
  sessionStorage.clear();
  void api('/auth/logout', {})
    .catch(() => undefined)
    .finally(() => location.replace('/login'));
}

// Two Esc presses within a second (SPEC §17.2)
export function useDoubleEsc(run: () => void) {
  useEffect(() => {
    let lastEsc = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (e.timeStamp - lastEsc < 1000) run();
      lastEsc = e.timeStamp;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [run]);
}

export function QuickExit() {
  const { t } = useTranslation();
  useDoubleEsc(signOut);

  useEffect(() => {
    let timer = 0;
    const reset = () => {
      clearTimeout(timer);
      timer = window.setTimeout(signOut, IDLE_MS);
    };
    const events = ['pointerdown', 'pointermove', 'keydown', 'scroll'];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, []);

  return (
    <button type="button" onClick={signOut}>
      {t('console.signOut')}
    </button>
  );
}
