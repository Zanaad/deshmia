// Seal: the record sheet with stamp, fields, hash, time and downloads (SPEC §17.3 screen 6)
import { DownloadSimpleIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLoaderData, type LoaderFunctionArgs } from 'react-router';
import type { SealResponse } from '@deshmia/shared/api-types';
import { API, api } from '../api.ts';
import { HashText, UtcTime } from '../components/HashText.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { Stamp } from '../stamp/Stamp.tsx';

export const loader = ({ params }: LoaderFunctionArgs) => api<SealResponse>(`/seals/${params.id}`);

const show = (value: unknown) =>
  value === null ? '—' : Array.isArray(value) ? value.join('\n') || '—' : String(value);

export function Component() {
  const { t } = useTranslation();
  const seal = useLoaderData() as SealResponse;
  const { manifest } = seal;
  const [stamp, setStamp] = useState<'sealing' | 'sealed'>('sealing');
  useEffect(() => {
    const done = window.setTimeout(() => setStamp('sealed'), 600);
    return () => window.clearTimeout(done);
  }, []);

  return (
    <Sheet
      margin={
        <>
          <Stamp
            state={stamp}
            protocolNo={seal.protocolNo}
            time={seal.tsaGenTime}
            hash={seal.manifestSha256}
          />
          <span>{seal.protocolNo}</span>
          <UtcTime iso={seal.tsaGenTime} />
        </>
      }
    >
      <h1>{t('pages.seal')}</h1>
      {seal.recommendedMode === 'defer' && <p className="caution">⚠ {t('seal.deferCaution')}</p>}
      <dl>
        <dt>{t('verify.protocolNo')}</dt>
        <dd className="mono">{seal.protocolNo}</dd>
        <dt>{t('seal.caseCode')}</dt>
        <dd>
          <Link to="/" className="mono">
            {seal.caseCode}
          </Link>
        </dd>
        <dt>{t('caseDetail.mode')}</dt>
        <dd>
          {t(`caseDetail.modes.${seal.mode}`)} ·{' '}
          <span className="mono">{manifest.server_name}</span>
        </dd>
        {Object.entries(manifest.fields).map(([key, value]) => (
          <div key={key}>
            <dt>{t(`seal.fields.${key}`)}</dt>
            <dd style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{show(value)}</dd>
          </div>
        ))}
        <dt>{t('verify.fingerprint')}</dt>
        <dd>
          <HashText>{seal.manifestSha256}</HashText>
        </dd>
        <dt>{t('verify.timestamp')}</dt>
        <dd>
          <UtcTime iso={seal.tsaGenTime} seconds />
        </dd>
      </dl>
      <p>
        <a href={`${API}/seals/${seal.id}/bundle`} download>
          <DownloadSimpleIcon size={20} weight="light" aria-hidden /> {t('seal.downloadBundle')}
        </a>
      </p>

      <h2>{t('seal.proves.title')}</h2>
      <ul>
        {(t('seal.proves.items', { returnObjects: true }) as string[]).map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <h2>{t('seal.notProves.title')}</h2>
      <ul>
        {(t('seal.notProves.items', { returnObjects: true }) as string[]).map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </Sheet>
  );
}
