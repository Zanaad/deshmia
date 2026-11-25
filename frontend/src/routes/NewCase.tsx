// New case: consent and the three safety questions; caution on defer (SPEC §17.3 screen 3, §8)
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { CreateCaseResponse } from '@deshmia/shared/api-types';
import { api, ApiError } from '../api.ts';
import { Sheet } from '../components/Sheet.tsx';

const QUESTIONS = ['sharedPassword', 'hisEmailOrPhone', 'safeNow'] as const;
type Answers = Partial<Record<(typeof QUESTIONS)[number], boolean>>;

export function Component() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [consent, setConsent] = useState(false);
  const [answers, setAnswers] = useState<Answers>({});
  const [created, setCreated] = useState<CreateCaseResponse>();
  const [error, setError] = useState<string>();
  const complete = consent && QUESTIONS.every((q) => answers[q] !== undefined);

  async function create() {
    try {
      const result = await api<CreateCaseResponse>('/cases', { consent: true, safety: answers });
      if (result.recommendedMode === 'defer') setCreated(result);
      else navigate(`/cases/${result.id}`, { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.messageKey : 'errors.internal');
    }
  }

  if (created) {
    return (
      <Sheet>
        <h1 className="mono">{created.code}</h1>
        <p className="caution">⚠ {t('newCase.caution')}</p>
        <button
          type="button"
          className="primary"
          onClick={() => navigate(`/cases/${created.id}`, { replace: true })}
        >
          {t('newCase.openCase')}
        </button>
      </Sheet>
    );
  }

  return (
    <Sheet>
      <h1>{t('pages.newCase')}</h1>
      <fieldset>
        <label style={{ fontSize: 15 }}>
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />{' '}
          {t('newCase.consent')}
        </label>
      </fieldset>
      {QUESTIONS.map((q) => (
        <fieldset key={q}>
          <legend style={{ padding: 0 }}>{t(`newCase.questions.${q}`)}</legend>
          {([true, false] as const).map((value) => (
            <label key={String(value)} style={{ marginRight: 'var(--space-3)', fontSize: 15 }}>
              <input
                type="radio"
                name={q}
                checked={answers[q] === value}
                onChange={() => setAnswers({ ...answers, [q]: value })}
              />{' '}
              {t(value ? 'common.yes' : 'common.no')}
            </label>
          ))}
        </fieldset>
      ))}
      {error && (
        <p role="alert" className="broken">
          ✕ {t(error)}
        </p>
      )}
      <button type="button" className="primary" disabled={!complete} onClick={() => void create()}>
        {t('newCase.create')}
      </button>
    </Sheet>
  );
}
