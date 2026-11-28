// Typed fetch wrapper: credentials included, §9 envelope -> ApiError, 401 -> /login, forced password change -> /password
import type { ErrorCode, ErrorEnvelope } from '@deshmia/shared/api-types';

export const API = String(import.meta.env.VITE_API_ORIGIN ?? '/api');

export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly messageKey: string,
    readonly status: number,
  ) {
    super(code);
  }
}

// A body makes it a POST
export async function api<T = void>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(API + path, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // replace(): Back must not return to a page whose session ended. Her pages handle 401 themselves
  if (res.status === 401 && path !== '/auth/login' && !path.startsWith('/client/')) {
    location.replace('/login');
  }
  if (!res.ok) {
    const envelope = (await res.json().catch(() => undefined)) as ErrorEnvelope | undefined;
    const { code, messageKey } = envelope?.error ?? {
      code: 'INTERNAL',
      messageKey: 'errors.internal',
    };
    // Already on /password: no reload, or a background request would loop the page
    if (code === 'PASSWORD_CHANGE_REQUIRED' && location.pathname !== '/password') {
      location.replace('/password');
    }
    throw new ApiError(code, messageKey, res.status);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}
