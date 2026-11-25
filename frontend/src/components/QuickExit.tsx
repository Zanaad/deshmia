// Double-Esc / Close quick exit (SPEC §17.2); idle auto-lock comes in M6
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

// replace(), not assign(): Back must not return to this page
function leave() {
  sessionStorage.clear();
  location.replace(String(import.meta.env.VITE_QUICK_EXIT_URL));
}

export function QuickExit() {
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
  return (
    <button type="button" onClick={leave} style={{ float: 'right' }}>
      {t('quickExit.close')}
    </button>
  );
}
