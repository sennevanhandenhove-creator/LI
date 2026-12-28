import { XMLParser } from 'fast-xml-parser';
import type { Collector } from './types.js';
import type { RawItem } from '../types.js';
import { htmlToText, shortTitle } from './helpers.js';

export const rss: Collector = {
  id: 'rss',
  label: 'RSS / Atom feed (dark web news)',
  description: 'Curated threat intelligence and dark web news feeds.',
  lawful: 'Public feeds only.',
  sourceTypes: ['news'],
  fields: [
    { key: 'feedUrl', label: 'Feed URL', type: 'text', required: true, placeholder: 'https://example.com/feed.xml' },
    { key: 'maxItems', label: 'Max items per run', type: 'number', placeholder: '40' },
  ],
  defaults: { feedUrl: '', maxItems: 40 },
  async collect(_source, config, ctx) {
    if (!config.feedUrl) throw new Error('feedUrl is required');
    const res = await ctx.fetch(String(config.feedUrl), { headers: { 'user-agent': 'umbra-dwm/0.1', accept: 'application/rss+xml, application/atom+xml, text/xml' }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`Feed responded HTTP ${res.status}`);
    return parseFeed(await res.text(), Number(config.maxItems ?? 40));
  },
};

const arr = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const text = (v: any): string => (typeof v === 'string' ? v : v?.['#text'] ?? '');

export function parseFeed(xml: string, max = 40): RawItem[] {
  const doc = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' }).parse(xml);
  const out: RawItem[] = [];
  const rssItems = arr<any>(doc?.rss?.channel?.item);
  const atomEntries = arr<any>(doc?.feed?.entry);
  for (const it of rssItems) {
    const link = text(it.link);
    const body = htmlToText(text(it['content:encoded']) || text(it.description));
    out.push({ externalId: text(it.guid) || link || text(it.title), kind: 'news', title: shortTitle(htmlToText(text(it.title)), 200), content: body, author: text(it['dc:creator']) || undefined, url: link || undefined, publishedAt: it.pubDate ? safeDate(text(it.pubDate)) : undefined });
  }
  for (const it of atomEntries) {
    const link = arr<any>(it.link).find((l) => l['@_rel'] !== 'self')?.['@_href'] ?? '';
    out.push({ externalId: text(it.id) || link, kind: 'news', title: shortTitle(htmlToText(text(it.title)), 200), content: htmlToText(text(it.content) || text(it.summary)), url: link || undefined, publishedAt: safeDate(text(it.updated) || text(it.published)) });
  }
  return out.filter((i) => i.externalId && i.title).slice(0, max);
}

function safeDate(s: string): string | undefined {
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : new Date(t).toISOString();
}
