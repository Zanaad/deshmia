// mpc-tls policy (SPEC §11.2); the X field paths (rules 3-4) come with x-post-response.json in M4
import type { ErrorCode, WebhookPayload } from '@deshmia/shared/api-types';
import { parseTranscript } from '../webhook/transcript.ts';
import { hasForbidden } from './forbidden.ts';

// Returns the first failing code
export function checkXPost(payload: WebhookPayload, xApiHost: string | undefined): ErrorCode {
  const { sent, recv, recv_length } = payload.transcript;
  // Rule 5 first: leaked credentials outrank every other reason
  if (hasForbidden(sent) || hasForbidden(recv)) return 'POLICY_FORBIDDEN_CONTENT';
  // Rule 1: a capture from any other host is not the requested post
  if (!xApiHost || payload.server_name !== xApiHost) return 'POLICY_ID_MISMATCH';
  const parsed = parseTranscript(sent, recv, recv_length);
  if (!parsed || parsed.status !== 200) return 'POLICY_STATUS';
  try {
    JSON.parse(parsed.body?.toString() ?? '');
  } catch {
    return 'POLICY_BODY_NOT_JSON';
  }
  return 'POLICY_MISSING_FIELD'; // until M4: nothing is sealed without its fields
}
