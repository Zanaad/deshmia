// Staff (admins only): colleagues, invite links, deactivation
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLoaderData, useRevalidator } from 'react-router';
import {
  ROLES,
  type CreateInviteResponse,
  type Role,
  type StaffResponse,
} from '@deshmia/shared/api-types';
import { api, ApiError } from '../api.ts';
import { UtcTime } from '../components/HashText.tsx';
import { Ledger } from '../components/Ledger.tsx';
import { Sheet } from '../components/Sheet.tsx';

export const loader = () => api<StaffResponse>('/staff');

export function Component() {
  const { t } = useTranslation();
  const { staff } = useLoaderData() as StaffResponse;
  const { revalidate } = useRevalidator();
  const [role, setRole] = useState<Role>('caseworker');
  const [invite, setInvite] = useState<CreateInviteResponse>();
  const [confirming, setConfirming] = useState<string>();
  const [error, setError] = useState<string>();
  const fail = (err: unknown) =>
    setError(err instanceof ApiError ? err.messageKey : 'errors.internal');

  async function createInvite() {
    setError(undefined);
    try {
      setInvite(await api<CreateInviteResponse>('/invites', { role }));
    } catch (err) {
      fail(err);
    }
  }

  async function deactivate(id: string) {
    setError(undefined);
    setConfirming(undefined);
    try {
      await api(`/staff/${id}/deactivate`, {});
      await revalidate();
    } catch (err) {
      fail(err);
    }
  }

  return (
    <Sheet>
      <h1>{t('pages.staff')}</h1>

      <h2>{t('staff.invite')}</h2>
      <p className="muted">{t('staff.inviteNote')}</p>
      <div className="actions">
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {t(`staff.roles.${r}`)}
            </option>
          ))}
        </select>
        <button type="button" className="primary" onClick={() => void createInvite()}>
          {t('staff.createInvite')}
        </button>
      </div>
      {invite && (
        <label>
          {t('staff.link')}
          <input
            type="text"
            readOnly
            className="mono"
            value={`${location.origin}/invite#${invite.token}`}
            onFocus={(e) => e.target.select()}
          />
        </label>
      )}

      <h2>{t('staff.colleagues')}</h2>
      <Ledger
        head={[t('login.username'), t('staff.role'), t('staff.since'), t('staff.status'), '']}
        rows={staff.map((s) => ({
          key: s.id,
          cells: [
            <span className="mono">{s.username}</span>,
            t(`staff.roles.${s.role}`),
            <UtcTime iso={s.createdAt} />,
            <span className={`tag ${s.active ? 'intact' : 'muted'}`}>
              {s.active ? '✓' : '–'} {t(s.active ? 'staff.active' : 'staff.inactive')}
            </span>,
            s.active &&
              (confirming === s.id ? (
                <button type="button" className="broken" onClick={() => void deactivate(s.id)}>
                  {t('staff.confirmDeactivate')}
                </button>
              ) : (
                <button type="button" onClick={() => setConfirming(s.id)}>
                  {t('staff.deactivate')}
                </button>
              )),
          ],
        }))}
      />
      {error && (
        <p role="alert" className="broken">
          ✕ {t(error)}
        </p>
      )}
    </Sheet>
  );
}
