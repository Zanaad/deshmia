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
