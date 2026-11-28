// Telegram post fields from a t.me/s page, for the policy and the verifier (SPEC §11.3, §13.1)
import type { ErrorCode } from './api-types.ts';
import type { Manifest } from './bundle.ts';

export type TelegramPostFields = Extract<Manifest, { mode: 'witness' }>['fields'];

// What both HTML readers provide; each turns <br> into "\n" before reading
export interface HtmlNode {
  find(selector: string): HtmlNode[];
  attr(name: string): string | undefined;
  text(): string;
}

// SPEC §14: the only form the API fetches
export const TELEGRAM_POST_URL = /^https:\/\/t\.me\/s\/([A-Za-z0-9_]{5,32})\/([0-9]{1,15})$/;

export function telegramPostFields(root: HtmlNode, url: string): TelegramPostFields | ErrorCode {
  const match = TELEGRAM_POST_URL.exec(url);
  if (!match) return 'TARGET_URL_INVALID';
  const wanted = `${match[1]}/${match[2]}`.toLowerCase();
  // The page lists about ten posts around the requested one; a deleted post is simply missing
  const post = root.find('[data-post]').find((p) => p.attr('data-post')?.toLowerCase() === wanted);
  if (!post) return 'POLICY_ID_MISMATCH';
  const first = (selector: string) => post.find(selector)[0];
  const author_name = first('.tgme_widget_message_owner_name')?.text().trim();
  const posted_at = first('.tgme_widget_message_date time')?.attr('datetime');
  const post_text = first('.js-message_text')?.text().trim();
  if (!author_name || !posted_at || !post_text) return 'POLICY_MISSING_FIELD';
  return {
    channel: post.attr('data-post')!.split('/')[0]!,
    post_id: match[2]!,
    author_name,
    posted_at,
    post_text,
    // URLs only, never downloaded (CLAUDE.md invariant 5)
    media_urls: post.find('.tgme_widget_message_photo_wrap, video').flatMap((m) => {
      const u = m.attr('src') ?? /url\('([^']+)'\)/.exec(m.attr('style') ?? '')?.[1];
      return u ? [u] : [];
    }),
  };
}
