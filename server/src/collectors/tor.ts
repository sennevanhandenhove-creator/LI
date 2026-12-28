import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import * as cheerio from 'cheerio';
import { SocksProxyAgent } from 'socks-proxy-agent';
import type { Collector } from './types.js';
import type { RawItem } from '../types.js';
import { classifyKind, shortTitle } from './helpers.js';
import { sleep } from '../util.js';

const MAX_BODY = 2 * 1024 * 1024;

export interface HttpResult {
  status: number;
  body: string;
  headers: http.IncomingHttpHeaders;
}

export function httpGet(url: string, opts: { proxy?: string; userAgent: string; timeoutMs?: number }): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return reject(new Error('Only http(s) URLs are supported'));
    const lib = u.protocol === 'https:' ? https : http;
    const agent = opts.proxy ? new SocksProxyAgent(opts.proxy) : undefined;
    const req = lib.request(
      u,
      { method: 'GET', agent, headers: { 'user-agent': opts.userAgent, accept: 'text/html,*/*' }, timeout: opts.timeoutMs ?? 45_000 },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > MAX_BODY) {
            req.destroy(new Error('Response too large'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8'), headers: res.headers }));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.on('error', reject);
    req.end();
  });
}

export function robotsAllows(robots: string, path: string, ua = 'umbra'): boolean {
  let applies = false;
  const disallow: string[] = [];
  const allow: string[] = [];
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    const [k, ...rest] = line.split(':');
    const v = rest.join(':').trim();
    const key = k.toLowerCase();
    if (key === 'user-agent') applies = v === '*' || ua.toLowerCase().includes(v.toLowerCase());
    else if (applies && key === 'disallow' && v) disallow.push(v);
    else if (applies && key === 'allow' && v) allow.push(v);
  }
  const longest = (list: string[]) => list.filter((p) => path.startsWith(p)).sort((a, b) => b.length - a.length)[0]?.length ?? -1;
  return longest(allow) >= longest(disallow);
}

export const torCrawler: Collector = {
  id: 'tor_crawler',
  label: 'Web / Tor crawler (configurable)',
  description:
    'Fetches operator-specified pages, optionally through a Tor SOCKS5 proxy, and extracts listings using CSS selectors. Restricted to an allowlist of hosts, honours robots.txt and rate limits. Ships disabled: you must point it at sources you are legally permitted to access.',
  lawful: 'Operator is responsible for legal authorisation. No login bypass, CAPTCHA solving, purchase or download of stolen data is implemented.',
  sourceTypes: ['forum', 'marketplace', 'paste', 'news', 'other'],
  fields: [
    { key: 'startUrls', label: 'Start URLs (one per line)', type: 'textarea', required: true },
    { key: 'proxy', label: 'SOCKS5 proxy', type: 'text', placeholder: 'socks5h://127.0.0.1:9050', help: 'Required for .onion hosts. Use socks5h so DNS resolves inside Tor.' },
    { key: 'allowedHosts', label: 'Allowed hosts (comma separated)', type: 'text', placeholder: 'defaults to hosts of start URLs' },
    { key: 'itemSelector', label: 'Item CSS selector', type: 'text', placeholder: 'article.post, tr.listing' },
    { key: 'titleSelector', label: 'Title selector (within item)', type: 'text', placeholder: 'h2, .title' },
    { key: 'authorSelector', label: 'Author selector (within item)', type: 'text', placeholder: '.author' },
    { key: 'followSelector', label: 'Pagination link selector', type: 'text', placeholder: 'a.next' },
    { key: 'maxPages', label: 'Max pages per run', type: 'number', placeholder: '10' },
    { key: 'delayMs', label: 'Delay between requests (ms)', type: 'number', placeholder: '3000' },
    { key: 'respectRobots', label: 'Respect robots.txt', type: 'boolean' },
  ],
  defaults: { startUrls: '', proxy: '', allowedHosts: '', maxPages: 10, delayMs: 3000, respectRobots: true },
  async collect(_source, config) {
    const starts = String(config.startUrls ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    if (!starts.length) throw new Error('At least one start URL is required');
    const proxy = String(config.proxy ?? '').trim() || undefined;
    const allowed = new Set(
      String(config.allowedHosts ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean).concat(
        String(config.allowedHosts ?? '').trim() ? [] : starts.map((s) => new URL(s).host.toLowerCase()),
      ),
    );
    const maxPages = Math.min(Number(config.maxPages ?? 10), 200);
    const delay = Number(config.delayMs ?? 3000);
    const respect = config.respectRobots !== false && config.respectRobots !== 'false';
    const ua = 'Mozilla/5.0 (compatible; umbra-dwm/0.1; +threat-intel)';
    const queue = [...starts];
    const visited = new Set<string>();
    const robotsCache = new Map<string, string>();
    const out: RawItem[] = [];

    while (queue.length && visited.size < maxPages) {
      const url = queue.shift()!;
      if (visited.has(url)) continue;
      const u = new URL(url);
      if (!allowed.has(u.host.toLowerCase())) continue;
      if (u.hostname.endsWith('.onion') && !proxy) throw new Error('A SOCKS5 proxy (Tor) is required for .onion hosts');
      if (respect) {
        if (!robotsCache.has(u.origin)) {
          try {
            const r = await httpGet(`${u.origin}/robots.txt`, { proxy, userAgent: ua, timeoutMs: 20_000 });
            robotsCache.set(u.origin, r.status === 200 ? r.body : '');
          } catch {
            robotsCache.set(u.origin, '');
          }
        }
        if (!robotsAllows(robotsCache.get(u.origin)!, u.pathname)) continue;
      }
      visited.add(url);
      if (visited.size > 1) await sleep(delay);
      const res = await httpGet(url, { proxy, userAgent: ua });
      if (res.status >= 400) throw new Error(`${u.host} responded HTTP ${res.status}`);
      const $ = cheerio.load(res.body);
      out.push(...extractItems($, url, config));
      if (config.followSelector) {
        const href = $(String(config.followSelector)).first().attr('href');
        if (href) {
          try {
            queue.push(new URL(href, url).toString());
          } catch {
            /* ignore invalid link */
          }
        }
      }
    }
    return out;
  },
};

export function extractItems($: cheerio.CheerioAPI, pageUrl: string, config: Record<string, any>): RawItem[] {
  const items: RawItem[] = [];
  const sel = String(config.itemSelector ?? '').trim();
  const mk = (title: string, text: string, author: string | undefined, link: string | undefined, idx: number): RawItem => {
    const hash = crypto.createHash('sha1').update(`${title}\n${text}`).digest('hex').slice(0, 16);
    return {
      externalId: `${pageUrl}#${hash}`,
      kind: classifyKind(`${title} ${text}`),
      title: shortTitle(title || text, 200),
      content: text.slice(0, 8000),
      author: author || undefined,
      url: link ?? pageUrl,
      metadata: { crawledFrom: pageUrl, position: idx },
    };
  };
  if (sel) {
    $(sel).each((i, el) => {
      const $el = $(el);
      const title = config.titleSelector ? $el.find(String(config.titleSelector)).first().text().trim() : $el.find('h1,h2,h3,h4,a').first().text().trim();
      const author = config.authorSelector ? $el.find(String(config.authorSelector)).first().text().trim() : '';
      const href = $el.find('a[href]').first().attr('href');
      let link: string | undefined;
      try {
        link = href ? new URL(href, pageUrl).toString() : undefined;
      } catch {
        link = undefined;
      }
      const text = $el.text().replace(/\s+/g, ' ').trim();
      if (text.length > 10) items.push(mk(title, text, author, link, i));
    });
  } else {
    $('script,style,noscript').remove();
    const text = $('body').text().replace(/\s+/g, ' ').trim();
    if (text) items.push(mk($('title').first().text().trim(), text, undefined, undefined, 0));
  }
  return items;
}
