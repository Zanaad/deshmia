// A record's fields as <dt>/<dd> rows, for the seal sheet and the verify page (SPEC §17.3)
import { useTranslation } from 'react-i18next';
import type { Manifest } from '@deshmia/shared/bundle';
import { HashText } from './HashText.tsx';

const show = (value: unknown) =>
  value === null ? '—' : Array.isArray(value) ? value.join('\n') || '—' : String(value);

export function FieldRows({ fields }: { fields: Manifest['fields'] }) {
  const { t } = useTranslation();
  return Object.entries(fields).map(([key, value]) => (
    <div key={key}>
      <dt>{t(`seal.fields.${key}`)}</dt>
      <dd style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {key === 'file_sha256' ? (
          <HashText>{String(value)}</HashText>
        ) : key === 'platform' ? (
          t(`platforms.${String(value)}`)
        ) : (
          show(value)
        )}
      </dd>
    </div>
  ));
}
