//  (SPEC §17.3)
import { useTranslation } from 'react-i18next';
import { Sheet } from '../components/Sheet.tsx';

export function Verify() {
  const { t } = useTranslation();
  return (
    <Sheet>
      <h1>{t('pages.verify')}</h1>
    </Sheet>
  );
}
