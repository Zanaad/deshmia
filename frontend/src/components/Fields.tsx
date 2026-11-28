// A record's fields as <dt>/<dd> rows, for the seal sheet and the verify page (SPEC §17.3)
import { useTranslation } from 'react-i18next';
import type { Manifest } from '@deshmia/shared/bundle';
import { HashText } from './HashText.tsx';

const show = (value: unknown) =>
  value === null || value === undefined
    ? '—'
    : Array.isArray(value)
      ? value.join('\n') || '—'
      : String(value);

// changed: fields that differ from the sealed response, with what it says (verify page only)
export function FieldRows({
  fields,
  changed = [],
}: {
  fields: Manifest['fields'];
  changed?: readonly { field: string; sealed: unknown }[];
}) {
  const { t } = useTranslation();
  const render = (key: string, value: unknown) =>
    key === 'file_sha256' ? (
      <HashText>{String(value)}</HashText>
    ) : key === 'platform' ? (
      t(`platforms.${String(value)}`)
    ) : (
      show(value)
    );
  return Object.entries(fields).map(([key, value]) => {
    const change = changed.find((c) => c.field === key);
    return (
      // States pair a word with a glyph (SPEC §17.2)
      <div key={key} style={change && { color: 'var(--broken)' }}>
        <dt>
          {t(`seal.fields.${key}`)}
          {change && <> · ✕ {t('verify.changedField')}</>}
        </dt>
        <dd style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {render(key, value)}
          {change && (
            <>
              <br />
              <span style={{ color: 'var(--ink-muted)' }}>{t('verify.sealedValue')}</span>{' '}
              <span style={{ color: 'var(--ink)' }}>{render(key, change.sealed)}</span>
            </>
          )}
        </dd>
      </div>
    );
  });
}
