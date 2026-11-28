// AppError, the SPEC §9 envelope and request validation
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { z } from 'zod';
import { messageKey, type ErrorCode } from '@deshmia/shared/api-types';

const HTTP: Partial<Record<ErrorCode, number>> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  BAD_CREDENTIALS: 401,
  NOT_FOUND: 404,
  RATE_LIMITED: 429,
  TARGET_URL_INVALID: 400,
  WITNESS_HOST_BLOCKED: 400,
  WITNESS_FETCH_FAILED: 502,
  FORBIDDEN: 403,
  PASSWORD_CHANGE_REQUIRED: 403,
  INVITE_INVALID: 404,
  USERNAME_TAKEN: 409,
  LAST_ADMIN: 409,
  CLIENT_CODE_INVALID: 401,
};

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

// details carry field paths only, never submitted values
export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new AppError('VALIDATION', { fields: result.error.issues.map((i) => i.path.join('.')) });
  }
  return result.data;
}

// Logs the request ID and error name only: messages can quote request bodies (CLAUDE.md invariant 4)
export const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
  let error = err instanceof AppError ? err : undefined;
  // body-parser errors: malformed JSON or an oversized body
  if (!error && typeof err === 'object' && err !== null && 'type' in err) {
    error = new AppError('VALIDATION');
  }
  if (!error) {
    req.log.error(
      { reqId: req.id, name: err instanceof Error ? err.name : typeof err },
      'internal',
    );
    error = new AppError('INTERNAL');
  }
  res.status(HTTP[error.code] ?? 500).json({
    error: { code: error.code, messageKey: messageKey(error.code), details: error.details },
  });
};

// SPEC §18 limits; per caseworker after requireSession, per case after requireClient, else per IP
export function limit(
  windowMs: number,
  max: number,
  per: boolean | 'case' = false,
): RequestHandler {
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(per === 'case' && { keyGenerator: (req) => req.clientCaseId ?? '' }),
    ...(per === true && { keyGenerator: (req) => req.caseworkerId ?? '' }),
    handler: (_req, _res, next) => next(new AppError('RATE_LIMITED')),
  });
}

// Placeholder for endpoints of later milestones
export const notImplemented: RequestHandler = (_req, res) => {
  res.sendStatus(501);
};
