import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { openDb } from '../db.js';
import { COLLECTORS } from '../collectors/index.js';
import { parseTelegramPreview } from '../collectors/telegram.js';
import { parseFeed } from '../collectors/rss.js';
import { robotsAllows } from '../collectors/tor.js';
import { listenIrc } from '../collectors/irc.js';
import { runSource } from '../scheduler.js';
import type { SourceRow } from '../types.js';

const ctx = (fetchImpl: typeof fetch) => ({ db: openDb(':memory:'), fetch: fetchImpl, now: () => new Date('2026-12-28T12:00:00Z') });
const src = {} as SourceRow;
const jsonFetch = (routes: Record<string, unknown>): typeof fetch =>
  (async (url: any) => {
    const u = String(url);
    const key = Object.keys(routes).find((k) => u.includes(k));
    if (!key) return new Response('not found', { status: 404 });
    return new Response(JSON.stringify(routes[key]), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as any;

describe('collectors', () => {
  it('ransomware_live maps victims to ransomware items', async () => {
    const items = await COLLECTORS.ransomware_live.collect(src, { baseUrl: 'https://api.test/v2', limit: 10 }, ctx(jsonFetch({
      '/recentvictims': [{ group: 'akira', victim: 'Acme Ltd', domain: 'acme.example', country: 'US', activity: 'Manufacturing', discovered: '2026-12-27T10:00:00Z', attackdate: '2026-12-20T00:00:00Z', description: 'Acme makes things', data_size: '10 GB', claim_url: 'http://x.onion/p/1' }, { group: 'x' }],
    })));
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('ransomware_post');
    expect(items[0].ransomware).toMatchObject({ group: 'akira', victim: 'Acme Ltd', domain: 'acme.example', sector: 'Manufacturing' });
  });

  it('hibp imports recent breaches and, with a key, breached domain accounts', async () => {
    const calls: string[] = [];
    const f = (async (url: any, init: any) => {
      calls.push(`${url}|${init?.headers?.['hibp-api-key'] ?? ''}`);
      if (String(url).endsWith('/breaches')) return new Response(JSON.stringify([
        { Name: 'OldCo', Title: 'OldCo', AddedDate: '2015-01-01T00:00:00Z', PwnCount: 5, Description: 'x', DataClasses: ['Emails'] },
        { Name: 'NewCo', Title: 'NewCo', Domain: 'newco.example', AddedDate: '2026-12-01T00:00:00Z', PwnCount: 1234, Description: '<b>Big</b> breach', DataClasses: ['Emails', 'Passwords'] },
      ]));
      if (String(url).includes('/breacheddomain/corp.example')) return new Response(JSON.stringify({ alice: ['NewCo'], bob: ['NewCo'] }));
      return new Response('', { status: 404 });
    }) as any;
    const items = await COLLECTORS.hibp.collect(src, { apiKey: 'k', domains: 'corp.example', sinceDays: 120, delayMs: 0 }, ctx(f));
    expect(items.map((i) => i.kind)).toEqual(['breach_db', 'credential_leak']);
    expect(items[0].content).toContain('Big breach');
    expect(items[1].credentials).toHaveLength(2);
    expect(items[1].credentials![0].email).toBe('alice@corp.example');
    expect(calls.some((c) => c.endsWith('|k'))).toBe(true);
  });

  it('telegram public preview parser extracts messages', () => {
    const html = `<div class="tgme_channel_info_header_title">Logs Daily</div>
      <div class="tgme_widget_message" data-post="logs_daily/42"><div class="tgme_widget_message_text">Fresh stealer logs <br/>redline 5k hosts for northwind.example</div>
      <a class="tgme_widget_message_date"><time datetime="2026-12-27T10:00:00+00:00"></time></a></div>
      <div class="tgme_widget_message" data-post="logs_daily/43"><div class="tgme_widget_message_text">hello</div></div>`;
    const items = parseTelegramPreview(html, 'logs_daily');
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ externalId: 'logs_daily/42', kind: 'stealer_log', url: 'https://t.me/logs_daily/42', publishedAt: '2026-12-27T10:00:00.000Z' });
    expect(items[1].kind).toBe('chatter');
  });

  it('telegram collector rejects invalid channel names', async () => {
    await expect(COLLECTORS.telegram_public.collect(src, { channel: '../etc' }, ctx(fetch))).rejects.toThrow(/Invalid/);
  });

  it('rss parses RSS and Atom', () => {
    const rss = `<rss><channel><item><title>Stealer news</title><link>https://n.example/1</link><guid>g1</guid><description>&lt;p&gt;Body&lt;/p&gt;</description><pubDate>Mon, 27 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;
    const atom = `<feed><entry><id>a1</id><title>Atom entry</title><link href="https://n.example/a"/><updated>2026-12-27T10:00:00Z</updated><summary>Hi</summary></entry></feed>`;
    expect(parseFeed(rss)[0]).toMatchObject({ externalId: 'g1', title: 'Stealer news', kind: 'news', content: 'Body' });
    expect(parseFeed(atom)[0]).toMatchObject({ externalId: 'a1', url: 'https://n.example/a' });
  });

  it('robots parser honours disallow and allow', () => {
    const robots = 'User-agent: *\nDisallow: /private\nAllow: /private/public';
    expect(robotsAllows(robots, '/private/x')).toBe(false);
    expect(robotsAllows(robots, '/private/public/y')).toBe(true);
    expect(robotsAllows(robots, '/open')).toBe(true);
  });

  describe('crawler and irc against local servers', () => {
    let server: http.Server;
    let ircServer: net.Server;
    let base = '';
    let ircPort = 0;
    const hits: string[] = [];
    beforeAll(async () => {
      server = http.createServer((req, res) => {
        hits.push(req.url!);
        if (req.url === '/robots.txt') return res.end('User-agent: *\nDisallow: /secret');
        if (req.url === '/secret') return res.end('<html>should not be fetched</html>');
        if (req.url === '/forum?page=2') return res.end('<html><body><article class="post"><h2>[SELL] RDP access bank</h2><span class="author">broker9</span> selling rdp access to a finance company price $2000</article></body></html>');
        res.end(`<html><head><title>Board</title></head><body>
          <article class="post"><h2>Database dump corp.example</h2><span class="author">seller1</span> leaked database with customer records for corp.example</article>
          <article class="post"><h2>Hello</h2><span class="author">newbie</span> just saying hi to everyone on the board</article>
          <a class="next" href="/forum?page=2">next</a><a href="/secret">s</a></body></html>`);
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      ircServer = net.createServer((sock) => {
        sock.setEncoding('utf8');
        sock.on('data', (d: string) => {
          if (d.includes('USER')) sock.write(':srv 001 umbra :Welcome\r\n');
          if (d.includes('JOIN')) {
            sock.write(':seller!u@h PRIVMSG #leaks :selling fresh combolist 5M corp.example users\r\n');
            sock.write(':x!u@h PRIVMSG #leaks :hi\r\n');
          }
        });
      });
      await new Promise<void>((r) => ircServer.listen(0, '127.0.0.1', r));
      ircPort = (ircServer.address() as AddressInfo).port;
    });
    afterAll(() => { server.close(); ircServer.close(); });

    it('tor_crawler extracts listings, follows pagination, honours robots and allowlist', async () => {
      const items = await COLLECTORS.tor_crawler.collect(src, { startUrls: `${base}/forum`, itemSelector: 'article.post', titleSelector: 'h2', authorSelector: '.author', followSelector: 'a.next', maxPages: 5, delayMs: 0, respectRobots: true }, ctx(fetch));
      expect(items.map((i) => i.author).sort()).toEqual(['broker9', 'newbie', 'seller1']);
      expect(items.find((i) => i.author === 'broker9')!.kind).toBe('access_sale');
      expect(hits).toContain('/robots.txt');
      expect(hits).not.toContain('/secret');
    });

    it('tor_crawler refuses onion hosts without a proxy and off-allowlist hosts', async () => {
      await expect(COLLECTORS.tor_crawler.collect(src, { startUrls: 'http://abcdefghijklmnop.onion/', delayMs: 0 }, ctx(fetch))).rejects.toThrow(/proxy/i);
      const items = await COLLECTORS.tor_crawler.collect(src, { startUrls: `${base}/forum`, allowedHosts: 'other.example', delayMs: 0 }, ctx(fetch));
      expect(items).toHaveLength(0);
    });

    it('irc listener collects channel messages', async () => {
      const items = await listenIrc({ host: '127.0.0.1', port: ircPort, tls: false, nick: 'umbra', channels: ['#leaks'], seconds: 1 });
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ kind: 'combolist', author: 'seller' });
    });

    it('runSource ingests collector output and records run history', async () => {
      const db = openDb(':memory:');
      db.prepare("INSERT INTO sources(id,name,type,connector,config,created_at) VALUES('s1','Crawler','forum','tor_crawler',?, 'x')").run(JSON.stringify({ startUrls: `${base}/forum`, itemSelector: 'article.post', titleSelector: 'h2', authorSelector: '.author', maxPages: 1, delayMs: 0, respectRobots: false }));
      db.prepare("INSERT INTO assets(id,type,value,config,created_at,updated_at) VALUES('a1','domain','corp.example','{}','x','x')").run();
      const res = await runSource(db, 's1');
      expect(res).toMatchObject({ status: 'ok', created: 2 });
      expect(res.alerts).toBeGreaterThanOrEqual(1);
      expect(db.prepare('SELECT status FROM collector_runs').get()).toEqual({ status: 'ok' });
      const again = await runSource(db, 's1');
      expect(again.created).toBe(0);
    });

    it('runSource records connector errors without throwing', async () => {
      const db = openDb(':memory:');
      db.prepare("INSERT INTO sources(id,name,type,connector,config,created_at) VALUES('s2','Bad','telegram','telegram_public','{\"channel\":\"x\"}','x')").run();
      const res = await runSource(db, 's2');
      expect(res.status).toBe('error');
      expect((db.prepare('SELECT last_status FROM sources WHERE id = ?').get('s2') as any).last_status).toBe('error');
    });
  });

  it('discord connector reads bot-visible channel messages', async () => {
    const f = (async (url: any, init: any) => {
      expect(init.headers.authorization).toBe('Bot tok');
      if (String(url).endsWith('/channels/12345')) return new Response(JSON.stringify({ id: '12345', guild_id: '999', name: 'leaks' }));
      return new Response(JSON.stringify([{ id: '1', content: 'fresh combo list for sale', timestamp: '2026-12-27T10:00:00Z', author: { username: 'dealer' } }]));
    }) as any;
    const items = await COLLECTORS.discord_bot.collect(src, { botToken: 'tok', channelIds: '12345' }, ctx(f));
    expect(items[0]).toMatchObject({ externalId: '1', author: 'dealer', kind: 'combolist', url: 'https://discord.com/channels/999/12345/1' });
  });
});
