// Reads Telegram HTML with cheerio for the shared field paths (SPEC §14)
import { load, type Cheerio, type CheerioAPI } from 'cheerio';
import type { HtmlNode } from '@deshmia/shared/telegram-post';

type AnyNode = Parameters<CheerioAPI['contains']>[0];

export function readHtml(html: string): HtmlNode {
  const $ = load(html);
  $('br').replaceWith('\n');
  const wrap = (el: Cheerio<AnyNode>): HtmlNode => ({
    find: (selector) =>
      el
        .find(selector)
        .toArray()
        .map((n) => wrap($(n))),
    attr: (name) => el.attr(name),
    text: () => el.text(),
  });
  return wrap($.root());
}
