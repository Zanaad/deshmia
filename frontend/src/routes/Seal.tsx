// Seal: the record sheet with stamp, fields, hash, time and downloads (SPEC §17.3 screen 6)
import { DownloadSimpleIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLoaderData, type LoaderFunctionArgs } from 'react-router';
import { LANGS, type Lang, type SealResponse } from '@deshmia/shared/api-types';
import { API, api } from '../api.ts';
import { FieldRows } from '../components/Fields.tsx';
import { HashText, UtcTime } from '../components/HashText.tsx';
import { Sheet } from '../components/Sheet.tsx';
import { Stamp } from '../stamp/Stamp.tsx';

export const loader = ({ params }: LoaderFunctionArgs) => api<SealResponse>(`/seals/${params.id}`);

export function Component() {
  const { t, i18n } = useTranslation();
  const seal = useLoaderData() as SealResponse;
  const { manifest } = seal;
  // Intake records say less, and say so (SPEC §17.3)
  const list = manifest.mode === 'intake' ? 'intake' : 'items';
  const [pdfLang, setPdfLang] = useState(i18n.language as Lang);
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
      <dl className="record">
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
          {t(`caseDetail.modes.${seal.mode}`)}
          {'server_name' in manifest && (
            <>
              {' · '}
              <span className="mono">{manifest.server_name}</span>
            </>
          )}
          <br />
          <strong>{t(`trust.${seal.mode}`)}</strong>
        </dd>
        <FieldRows fields={manifest.fields} />
        <dt>{t('verify.fingerprint')}</dt>
        <dd>
          <HashText>{seal.manifestSha256}</HashText>
        </dd>
        <dt>{t('verify.timestamp')}</dt>
        <dd>
          <UtcTime iso={seal.tsaGenTime} seconds />
        </dd>
      </dl>
      <div className="actions">
        <a className="button" href={`${API}/seals/${seal.id}/bundle`} download>
          <DownloadSimpleIcon size={20} weight="light" aria-hidden />
          {t('seal.downloadBundle')}
        </a>
        {/* The PDF language is chosen per download; it defaults to the console's (SPEC §17.3 screen 6) */}
        <a
          className="button"
          href={`${API}/seals/${seal.id}/certificate.pdf?lang=${pdfLang}`}
          download
        >
          <DownloadSimpleIcon size={20} weight="light" aria-hidden />
          {t('seal.downloadCertificate')}
        </a>
        <select
          aria-label={t('console.language')}
          value={pdfLang}
          onChange={(e) => setPdfLang(e.target.value as Lang)}
        >
          {LANGS.map((code) => (
            <option key={code} value={code}>
              {code.toUpperCase()}
            </option>
          ))}
        </select>
      </div>

      <h2>{t('seal.proves.title')}</h2>
      <ul>
        {(t(`seal.proves.${list}`, { returnObjects: true }) as string[]).map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <h2>{t('seal.notProves.title')}</h2>
      <ul>
        {(t(`seal.notProves.${list}`, { returnObjects: true }) as string[]).map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </Sheet>
  );
}
