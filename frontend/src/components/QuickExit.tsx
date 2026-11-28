// Double-Esc quick exit: Close on the safe page, Sign out in the console, plus its 5-minute idle lock (SPEC §17.2)
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../api.ts';

const IDLE_MS = 5 * 60_000;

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

export function QuickExit({ console = false }: { console?: boolean }) {
  const { t } = useTranslation();
  const exit = console ? signOut : leave;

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
    if (!console) return;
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
  }, [console]);

  return (
    <button type="button" onClick={exit}>
      {t(console ? 'console.signOut' : 'quickExit.close')}
    </button>
  );
}
