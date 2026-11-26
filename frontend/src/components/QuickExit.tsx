// Double-Esc / Close quick exit, and the 5-minute idle auto-lock on console routes (SPEC §17.2)
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../api.ts';

const IDLE_MS = 5 * 60_000;

// replace(), not assign(): Back must not return to this page
function leave() {
  sessionStorage.clear();
  location.replace(String(import.meta.env.VITE_QUICK_EXIT_URL));
}

export function QuickExit({ autoLock = false }: { autoLock?: boolean }) {
  const { t } = useTranslation();

  useEffect(() => {
    let lastEsc = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (e.timeStamp - lastEsc < 1000) leave();
      lastEsc = e.timeStamp;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!autoLock) return;
    let timer = 0;
    const lock = () =>
      void api('/auth/logout', {})
        .catch(() => undefined)
        .finally(() => location.replace('/login'));
    const reset = () => {
      clearTimeout(timer);
      timer = window.setTimeout(lock, IDLE_MS);
    };
    const events = ['pointerdown', 'pointermove', 'keydown', 'scroll'];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [autoLock]);

  return (
    <button type="button" onClick={leave} style={{ float: 'right' }}>
      {t('quickExit.close')}
    </button>
  );
}
