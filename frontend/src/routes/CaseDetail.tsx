//  (SPEC §17.3)
import { useTranslation } from 'react-i18next';
import { Sheet } from '../components/Sheet.tsx';

export function CaseDetail() {
  const { t } = useTranslation();
  return (
    <Sheet>
      <h1>{t('pages.caseDetail')}</h1>
    </Sheet>
  );
}
