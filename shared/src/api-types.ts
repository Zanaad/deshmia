// Request/response types for every endpoint (SPEC §8), filled per milestone
import { z } from 'zod';
import { intakeFields, type KeysJson, type Manifest } from './bundle.ts';

// SPEC §9; messageKey is "errors." + camelCase(code)
export const ERROR_CODES = [
  'VALIDATION',
  'UNAUTHENTICATED',
  'BAD_CREDENTIALS',
  'NOT_FOUND',
  'RATE_LIMITED',
  'TARGET_URL_INVALID',
  'WITNESS_HOST_BLOCKED',
  'WITNESS_FETCH_FAILED',
  'POLICY_STATUS',
  'POLICY_MISSING_FIELD',
  'POLICY_FORBIDDEN_CONTENT',
  'POLICY_ID_MISMATCH',
  'POLICY_BODY_NOT_JSON',
  'TSA_UNAVAILABLE',
  'FORBIDDEN',
  'PASSWORD_CHANGE_REQUIRED',
  'INVITE_INVALID',
  'USERNAME_TAKEN',
  'LAST_ADMIN',
  'CLIENT_CODE_INVALID',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export const messageKey = (code: ErrorCode) =>
  `errors.${code.toLowerCase().replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())}`;
export interface ErrorEnvelope {
  error: { code: ErrorCode; messageKey: string; details: Record<string, unknown> };
}

// SPEC §5.1 step 3
export const X_POST_URL = /^https:\/\/(x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/status\/[0-9]{1,25}$/;

export const loginRequest = z.object({
  username: z.string().min(1).max(64),
  password: z.string().min(1).max(256),
});
export const ROLES = ['admin', 'caseworker'] as const;
export type Role = (typeof ROLES)[number];
export interface MeResponse {
  username: string;
  role: Role;
  createdAt: string;
}
const username = z.string().regex(/^[a-z0-9._-]{3,32}$/);
const newPassword = z.string().min(12).max(256);
export const changePasswordRequest = z.object({
  current: z.string().min(1).max(256),
  next: newPassword,
});
export const createInviteRequest = z.object({ role: z.enum(ROLES) });
// The link is built by the browser as /invite#<token>, so the token never reaches a server log
export interface CreateInviteResponse {
  token: string;
  expiresAt: string;
}
export const acceptInviteRequest = z.object({
  token: z.string().max(64),
  username,
  password: newPassword,
});
export interface StaffResponse {
  staff: { id: string; username: string; role: Role; active: boolean; createdAt: string }[];
}

export type RecommendedMode = 'mpc-tls' | 'defer';
export type CaptureMode = 'mpc-tls' | 'witness' | 'intake';
export type CaptureStatus = 'pending' | 'sealed' | 'rejected' | 'expired' | 'abandoned';

export const createCaseRequest = z.object({
  consent: z.literal(true),
  safety: z.object({
    sharedPassword: z.boolean(),
    hisEmailOrPhone: z.boolean(),
    safeNow: z.boolean(),
  }),
});
export interface CreateCaseResponse {
  id: string;
  code: string;
  recommendedMode: RecommendedMode;
}
export interface CaseListResponse {
  cases: {
    id: string;
    code: string;
    createdAt: string;
    sealCount: number;
    lastSealAt: string | null;
    lastProtocolNo: string | null;
  }[];
}
export interface CaseDetailResponse {
  id: string;
  code: string;
  recommendedMode: RecommendedMode;
  captures: {
    id: string;
    mode: CaptureMode;
    status: CaptureStatus;
    targetUrl: string;
    createdAt: string;
    rejectReason: ErrorCode | null;
    sealId: string | null;
  }[];
  clientAccess: ClientAccess;
  under18: boolean;
  country: Country | null;
  fromHer: FromHerItem[];
}

// Her country, for the danger button's number (SPEC §5.6)
export const COUNTRIES = ['AL', 'XK', 'MK', 'RS', 'BA', 'ME', 'HR'] as const;
export type Country = (typeof COUNTRIES)[number];
// SPEC §23: verified numbers only, never guessed; null falls back to 112 with a "to be confirmed" note
export const EMERGENCY_NUMBERS: Record<Country, string | null> = {
  AL: null,
  XK: null,
  MK: null,
  RS: null,
  BA: null,
  ME: null,
  HR: null,
};
export const FALLBACK_EMERGENCY = '112';
export const emergencyNumber = (country: Country | null) =>
  (country && EMERGENCY_NUMBERS[country]) || FALLBACK_EMERGENCY;

// Her links: the platform is only a guess from the address, to help the caseworker sort them
export const LINK_PLATFORMS = [
  'x',
  'telegram',
  'instagram',
  'facebook',
  'tiktok',
  'other',
] as const;
export type LinkPlatform = (typeof LINK_PLATFORMS)[number];
export function guessPlatform(url: string): LinkPlatform {
  const host = new URL(url).hostname.toLowerCase().replace(/^(www|m|mobile)\./, '');
  if (host === 'x.com' || host === 'twitter.com') return 'x';
  if (host === 't.me' || host === 'telegram.me') return 'telegram';
  if (host === 'instagram.com') return 'instagram';
  if (host === 'facebook.com' || host === 'fb.com') return 'facebook';
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return 'tiktok';
  return 'other';
}

export const caseSettingsRequest = z.object({
  under18: z.boolean(),
  country: z.enum(COUNTRIES).nullable(),
});
export const clientLinkRequest = z.object({
  url: z.url({ protocol: /^https?$/ }).max(2048),
});
export const alertLocation = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100_000),
});
export type AlertLocation = z.infer<typeof alertLocation>;
export interface CreateAlertResponse {
  id: string;
}
export interface AlertsResponse {
  alerts: {
    id: string;
    caseId: string;
    caseCode: string;
    createdAt: string;
    seenAt: string | null;
    location: AlertLocation | null;
  }[];
}
// What she sent (SPEC §5.6): a file (sealed at once) or a link, for the caseworker to sort
export interface FromHerItem {
  id: string;
  kind: 'file' | 'link';
  mediaType: string | null;
  sizeBytes: number | null;
  url: string | null;
  platform: LinkPlatform | null;
  sealId: string | null;
  source: Source | null;
  createdAt: string;
  openedAt: string | null;
  checkedAt: string | null;
  doneAt: string | null;
}
// Where an item really comes from, set by the caseworker when organizing it (SPEC §5.6)
export const SOURCES = [
  'whatsapp',
  'viber',
  'instagram',
  'facebook',
  'tiktok',
  'telegram',
  'x',
  'other',
] as const;
export type Source = (typeof SOURCES)[number];
export const uploadActionRequest = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['opened', 'checked', 'done', 'delete']) }),
  z.object({ action: z.literal('source'), source: z.enum(SOURCES) }),
]);
export interface SealLinkResponse {
  sealId: string | null;
  status: CaptureStatus;
}

// Her access to her own case (SPEC §5.5): a code, never an account
export interface ClientAccess {
  status: 'none' | 'active' | 'locked';
  createdAt: string | null;
  downloadsAllowed: boolean;
}
export interface CreateClientCodeResponse {
  code: string;
}
export const clientDownloadsRequest = z.object({ allowed: z.boolean() });
export const clientLoginRequest = z.object({ code: z.string().min(1).max(64) });
export interface ClientCaseResponse {
  downloadsAllowed: boolean;
  emergencyNumber: string;
  records: { sealId: string; protocolNo: string; mode: CaptureMode; sealedAt: string }[];
}
export interface ClientRecordResponse {
  protocolNo: string;
  mode: CaptureMode;
  fields: Manifest['fields'];
}

export const createCaptureRequest = z.discriminatedUnion('mode', [
  z.object({ mode: z.enum(['mpc-tls', 'witness']), targetUrl: z.string().max(2048) }),
  // Strict: a file name or note would carry names (SPEC §5.4, CLAUDE.md invariant 11)
  z.strictObject({
    mode: z.literal('intake'),
    fileSha256: intakeFields.shape.file_sha256,
    sizeBytes: intakeFields.shape.size_bytes,
    mediaType: intakeFields.shape.media_type,
    platform: intakeFields.shape.platform,
  }),
]);
export interface CreateMpcTlsCaptureResponse {
  captureId: string;
  token: string;
  verifierUrl: string;
  proxyUrl: string;
  expiresAt: string;
}
export interface CaptureStatusResponse {
  status: CaptureStatus;
  rejectReason: ErrorCode | null;
  sealId: string | null;
}
// Witness and intake: sealed (or rejected) in the same request
export type CreateSealedCaptureResponse = { captureId: string } & CaptureStatusResponse;
export const abandonRequest = z.object({ reason: z.string().max(200) });

// The verifier's POST to /internal/webhook (SPEC §11.1); unknown keys are dropped
export const webhookPayload = z.object({
  server_name: z.string(),
  session: z.object({ id: z.string(), captureToken: z.string() }),
  transcript: z.object({
    sent: z.string(),
    recv: z.string(),
    sent_length: z.number().int().nonnegative(),
    recv_length: z.number().int().nonnegative(),
  }),
});
export type WebhookPayload = z.infer<typeof webhookPayload>;

export interface SealResponse {
  id: string;
  protocolNo: string;
  caseCode: string;
  recommendedMode: RecommendedMode;
  mode: CaptureMode;
  manifest: Manifest;
  manifestSha256: string;
  tsaGenTime: string;
  keyId: string;
}
export type KeysResponse = KeysJson;

// SPEC §17.2: interface and certificate languages; bcms is one Latin-script, ijekavian BCMS locale
export const LANGS = ['sq', 'en', 'mk', 'bcms'] as const;
export type Lang = (typeof LANGS)[number];
// <html lang> and the PDF's language tag: hbs is BCP 47 for the BCMS macrolanguage
export const HTML_LANG: Record<Lang, string> = { sq: 'sq', en: 'en', mk: 'mk', bcms: 'hbs' };

// GET /seals/:id/certificate.pdf (SPEC §8, §16)
export const certificateQuery = z.object({ lang: z.enum(LANGS).default('en') });
