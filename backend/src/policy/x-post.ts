// mpc-tls policy (SPEC §11.2): the first failing code, or the manifest content to seal
import { createHash } from 'node:crypto';
import type { ErrorCode, WebhookPayload } from '@deshmia/shared/api-types';
import { postIdOfTarget, postIdOfUrl, xPostFields } from '@deshmia/shared/x-post';
import type { ManifestContent } from '../seal/manifest.ts';
import { parseTranscript } from '../webhook/transcript.ts';
import { hasForbidden } from './forbidden.ts';

// The only response headers the plugin reveals (SPEC §6.1)
const HEADERS = ['date', 'content-type', 'content-length', 'transfer-encoding'];

export function checkXPost(
  payload: WebhookPayload,
  xApiHost: string | undefined,
  targetUrl: string,
  now = new Date(),
): { code: ErrorCode } | { content: ManifestContent } {
  const { sent, recv, recv_length } = payload.transcript;
  // Rule 5 first: leaked credentials outrank every other reason
  if (hasForbidden(sent) || hasForbidden(recv)) return { code: 'POLICY_FORBIDDEN_CONTENT' };
  // Rule 1: a capture from any other host is not the requested post
  if (!xApiHost || payload.server_name !== xApiHost) return { code: 'POLICY_ID_MISMATCH' };
  const parsed = parseTranscript(sent, recv, recv_length);
  if (!parsed || parsed.status !== 200) return { code: 'POLICY_STATUS' };
  let json: unknown;
  try {
    json = JSON.parse(parsed.body?.toString() ?? '');
  } catch {
    return { code: 'POLICY_BODY_NOT_JSON' };
  }
  const fields = xPostFields(json);
  if (!fields) return { code: 'POLICY_MISSING_FIELD' };
  // Rule 4: the same post in the response, the proven request and the caseworker's URL
  const id = fields.post_id;
  if (postIdOfTarget(parsed.target) !== id || postIdOfUrl(targetUrl) !== id) {
    return { code: 'POLICY_ID_MISMATCH' };
  }
  const body = parsed.body!;
  return {
    content: {
      mode: 'mpc-tls',
      server_name: payload.server_name,
      request: { method: parsed.method, target: parsed.target },
      response: {
        status: parsed.status,
        headers: Object.fromEntries(
          HEADERS.flatMap((h) => (h in parsed.headers ? [[h, parsed.headers[h]!]] : [])),
        ),
        body_b64: body.toString('base64'),
        body_sha256: createHash('sha256').update(body).digest('hex'),
      },
      fields,
      not_revealed: [
        { dir: 'sent', what: 'header', name: 'Cookie' },
        { dir: 'sent', what: 'header', name: 'authorization' },
        { dir: 'sent', what: 'header', name: 'x-csrf-token' },
        { dir: 'recv', what: 'headers', name: 'all others' },
      ],
      captured_at: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    },
  };
}
