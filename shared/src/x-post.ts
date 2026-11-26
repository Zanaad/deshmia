// The X post field paths, used by the policy and the verifier's re-derivation (SPEC §11.2, §13.1)
import type { Manifest } from './bundle.ts';

export type XPostFields = Extract<Manifest, { mode: 'mpc-tls' }>['fields'];

// Reads a path in untyped JSON; anything missing or of another type is undefined
const at = (v: unknown, ...path: (string | number)[]): unknown =>
  path.reduce<unknown>(
    (o, k) =>
      o !== null && typeof o === 'object' ? (o as Record<string | number, unknown>)[k] : undefined,
    v,
  );
const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined);
const list = (v: unknown) => (Array.isArray(v) ? (v as unknown[]) : []);

function mediaUrl(m: unknown): string | undefined {
  if (at(m, 'type') === 'photo') return str(at(m, 'media_url_https'));
  // Video and GIF: the highest-bitrate MP4
  const mp4 = list(at(m, 'video_info', 'variants')).filter(
    (v) => at(v, 'content_type') === 'video/mp4',
  );
  const bitrate = (v: unknown) => Number(at(v, 'bitrate') ?? 0);
  return str(at(mp4.sort((a, b) => bitrate(b) - bitrate(a))[0], 'url'));
}

// TweetResultByRestId: data.tweetResult.result, or its .tweet when wrapped for visibility
export function xPostFields(body: unknown): XPostFields | null {
  let r = at(body, 'data', 'tweetResult', 'result');
  if (at(r, '__typename') === 'TweetWithVisibilityResults') r = at(r, 'tweet');
  const user = at(r, 'core', 'user_results', 'result');
  const post_id = str(at(r, 'rest_id'));
  const author_id = str(at(user, 'rest_id'));
  const author_handle =
    str(at(user, 'core', 'screen_name')) ?? str(at(user, 'legacy', 'screen_name'));
  const created_at = str(at(r, 'legacy', 'created_at'));
  // Posts over 280 characters carry their full text in note_tweet
  const full_text =
    str(at(r, 'note_tweet', 'note_tweet_results', 'result', 'text')) ??
    str(at(r, 'legacy', 'full_text'));
  if (!post_id || !author_id || !author_handle || !created_at || !full_text) return null;
  return {
    post_id,
    author_id,
    author_handle,
    created_at,
    full_text,
    in_reply_to_id: str(at(r, 'legacy', 'in_reply_to_status_id_str')) ?? null,
    // URLs only, never downloaded (CLAUDE.md invariant 5)
    media_urls: list(at(r, 'legacy', 'extended_entities', 'media'))
      .map(mediaUrl)
      .filter((u): u is string => u !== undefined),
  };
}

// The post ID in an X post URL, and in the GraphQL request's tweetId variable
export const postIdOfUrl = (url: string) => /\/status\/(\d+)/.exec(url)?.[1];
export function postIdOfTarget(target: string): string | undefined {
  try {
    const vars = new URL(target, 'https://x.com').searchParams.get('variables') ?? '{}';
    return str(at(JSON.parse(vars), 'tweetId'));
  } catch {
    return undefined;
  }
}
