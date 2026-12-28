import * as cheerio from 'cheerio';
import type { Collector } from './types.js';
import type { RawItem } from '../types.js';
import { classifyKind, shortTitle } from './helpers.js';

export const telegramPublic: Collector = {
  id: 'telegram_public',
  label: 'Telegram public channel',
  description: 'Reads the public web preview (t.me/s/<channel>) of a public Telegram channel. No account, login or private group access is used.',
  lawful: 'Only publicly visible channel previews. Private channels/groups are intentionally unsupported.',
  sourceTypes: ['telegram'],
  fields: [
    { key: 'channel', label: 'Channel username', type: 'text', required: true, placeholder: 'channel_name' },
    { key: 'maxMessages', label: 'Max messages per run', type: 'number', placeholder: '50' },
    { key: 'baseUrl', label: 'Base URL', type: 'text', placeholder: 'https://t.me' },
  ],
  defaults: { channel: '', maxMessages: 50, baseUrl: 'https://t.me' },
  async collect(_source, config, ctx) {
    const channel = String(config.channel ?? '').replace(/^@/, '').trim();
    if (!/^[A-Za-z0-9_]{4,64}$/.test(channel)) throw new Error('Invalid Telegram channel username');
    const base = String(config.baseUrl || 'https://t.me').replace(/\/$/, '');
    const res = await ctx.fetch(`${base}/s/${channel}`, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; umbra-dwm/0.1)' }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Telegram preview responded HTTP ${res.status}`);
    const html = await res.text();
    return parseTelegramPreview(html, channel, base, Number(config.maxMessages ?? 50));
  },
};

export function parseTelegramPreview(html: string, channel: string, base = 'https://t.me', max = 50): RawItem[] {
  const $ = cheerio.load(html);
  const title = $('.tgme_channel_info_header_title').first().text().trim() || channel;
  const out: RawItem[] = [];
  $('.tgme_widget_message').each((_i, el) => {
    const post = $(el).attr('data-post');
    if (!post) return;
    const textEl = $(el).find('.tgme_widget_message_text').first();
    textEl.find('br').replaceWith('\n');
    const text = textEl.text().trim();
    if (!text) return;
    const datetime = $(el).find('.tgme_widget_message_date time').attr('datetime');
    out.push({
      externalId: post,
      kind: classifyKind(text),
      title: shortTitle(text),
      content: text,
      author: $(el).find('.tgme_widget_message_from_author').first().text().trim() || title,
      url: `${base}/${post}`,
      publishedAt: datetime ? new Date(datetime).toISOString() : undefined,
      metadata: { channel, channelTitle: title, views: $(el).find('.tgme_widget_message_views').first().text().trim() || undefined },
    });
  });
  return out.slice(-max);
}
