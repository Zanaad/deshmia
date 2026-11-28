// Witness policy (SPEC §11.3): the first failing code, or the manifest content to seal
import { createHash } from 'node:crypto';
import type { ErrorCode } from '@deshmia/shared/api-types';
import { telegramPostFields } from '@deshmia/shared/telegram-post';
import type { ManifestContent } from '../seal/manifest.ts';
import { readHtml } from '../witness/extract.ts';

// body: a 200 response, as witnessFetcher returns it
export function checkWitness(
  url: string,
  body: Buffer,
  now = new Date(),
): { code: ErrorCode } | { content: ManifestContent } {
  const fields = telegramPostFields(readHtml(body.toString('utf8')), url);
  if (typeof fields === 'string') return { code: fields };
  return {
    content: {
      mode: 'witness',
      server_name: 't.me',
      request: { method: 'GET', url },
      response: {
        status: 200,
        body_b64: body.toString('base64'),
        body_sha256: createHash('sha256').update(body).digest('hex'),
      },
      fields,
      not_revealed: [],
      captured_at: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    },
  };
}
