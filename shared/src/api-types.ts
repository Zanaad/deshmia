// Request/response types for every endpoint (SPEC §8), filled per milestone
import { z } from 'zod';
import type { KeysJson, Manifest } from './bundle.ts';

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
export interface MeResponse {
  username: string;
}

export type RecommendedMode = 'mpc-tls' | 'defer';
export type CaptureMode = 'mpc-tls' | 'witness';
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

export const createCaptureRequest = z.object({
  mode: z.enum(['mpc-tls', 'witness']),
  targetUrl: z.string().max(2048),
});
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
