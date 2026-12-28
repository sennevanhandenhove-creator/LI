import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../db.js';
import { login, makeApp } from './helpers.js';
import { processDeliveries } from '../notify/index.js';
import { ingestItem } from '../pipeline.js';
import type { SourceRow } from '../types.js';

let app: FastifyInstance;
let db: Db;
let auth: { cookie: string };
const j = (res: { body: string }) => JSON.parse(res.body);

beforeAll(async () => {
  ({ app, db } = await makeApp({ seed: true }));
  auth = (await login(app)).headers;
}, 60_000);
afterAll(async () => { await app.close(); });

const get = (url: string, headers = auth) => app.inject({ method: 'GET', url, headers });
const send = (method: 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, payload?: unknown, headers = auth) => app.inject({ method, url, payload: payload as any, headers });

describe('auth and RBAC', () => {
  it('requires authentication', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/v1/alerts' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: 'admin@umbra.local', password: 'wrong' } })).statusCode).toBe(401);
  });

  it('issues an HttpOnly session cookie and exposes the current user', async () => {
    const { res } = await login(app);
    expect(String(res.headers['set-cookie'])).toMatch(/HttpOnly/);
    expect(String(res.headers['set-cookie'])).toMatch(/SameSite=Strict/);
    expect(j(await get('/api/v1/auth/me')).user.role).toBe('admin');
  });

  it('keeps viewers read-only and hides admin endpoints from analysts', async () => {
    const viewer = (await login(app, 'viewer@umbra.local', 'umbra-viewer')).headers;
    expect((await get('/api/v1/alerts', viewer)).statusCode).toBe(200);
    expect((await send('POST', '/api/v1/assets', { type: 'keyword', value: 'x' }, viewer)).statusCode).toBe(403);
    const analyst = (await login(app, 'sara.whitfield@umbra.local', 'umbra-analyst')).headers;
    expect((await get('/api/v1/users', analyst)).statusCode).toBe(403);
    expect((await get('/api/v1/audit', analyst)).statusCode).toBe(403);
  });
});

describe('dashboard and alerts', () => {
  it('returns dashboard aggregates with coverage counters', async () => {
    const d = j(await get('/api/v1/dashboard?days=30'));
    expect(d.counters.dataPoints).toBeGreaterThan(500);
    expect(d.counters.telegramChannels).toBeGreaterThan(3);
    expect(d.kpis.openAlerts).toBeGreaterThan(0);
    expect(d.timeline).toHaveLength(30);
    expect(d.latestAlerts.length).toBeGreaterThan(0);
  });

  it('filters, sorts and exports alerts', async () => {
    const r = j(await get('/api/v1/alerts?severity=critical&status=open&sort=score'));
    expect(r.items.every((a: any) => a.severity === 'critical' && ['new', 'in_review', 'escalated'].includes(a.status))).toBe(true);
    const q = j(await get('/api/v1/alerts?q=access'));
    expect(q.items.every((a: any) => /access/i.test(a.title + a.summary))).toBe(true);
    const csv = await get('/api/v1/alerts/export.csv?severity=critical');
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.body.split('\n')[0]).toContain('ref,created_at');
  });

  it('runs the triage workflow with timeline events', async () => {
    const list = j(await get('/api/v1/alerts?status=new&pageSize=5'));
    const a = list.items[0];
    const me = j(await get('/api/v1/auth/me')).user;
    const p = await send('PATCH', `/api/v1/alerts/${a.id}`, { status: 'in_review', assignee_id: me.id, note: 'looking' });
    expect(p.statusCode).toBe(200);
    await send('POST', `/api/v1/alerts/${a.id}/comments`, { body: 'Checked with the owner' });
    await send('PATCH', `/api/v1/alerts/${a.id}`, { status: 'false_positive' });
    const detail = j(await get(`/api/v1/alerts/${a.id}`));
    expect(detail.alert.status).toBe('false_positive');
    expect(detail.alert.resolved_at).toBeTruthy();
    expect(detail.events.map((e: any) => e.type)).toEqual(expect.arrayContaining(['created', 'status_change', 'assign', 'comment']));
    expect((await send('PATCH', `/api/v1/alerts/${a.id}`, { status: 'bogus' })).statusCode).toBe(400);
    const bulk = j(await send('POST', '/api/v1/alerts/bulk', { ids: list.items.slice(1, 4).map((x: any) => x.id), status: 'resolved' }));
    expect(bulk.updated).toBe(3);
  });

  it('masks passwords by default and reveals them only under the clear-text policy', async () => {
    const stealer = j(await get('/api/v1/alerts?category=stealer_log&pageSize=1')).items[0];
    const masked = j(await get(`/api/v1/alerts/${stealer.id}`));
    expect(masked.credentialDisplay).toBe('masked');
    expect(masked.credentials[0].password).toMatch(/\*/);
    await send('PUT', '/api/v1/settings', { credential_display: 'clear' });
    const clear = j(await get(`/api/v1/alerts/${stealer.id}`));
    expect(clear.credentials[0].password).not.toMatch(/\*/);
    const viewer = (await login(app, 'viewer@umbra.local', 'umbra-viewer')).headers;
    expect(j(await get(`/api/v1/alerts/${stealer.id}`, viewer)).credentials[0].password).toMatch(/\*/);
    await send('PUT', '/api/v1/settings', { credential_display: 'masked' });
    const log = j(await get('/api/v1/audit?pageSize=200')).items;
    expect(log.some((e: any) => e.action === 'credentials_revealed')).toBe(true);
  });

  it('verifies and remediates exposed accounts through the identity provider', async () => {
    const a = db.prepare("SELECT id FROM alerts WHERE category IN ('stealer_log','vip_exposure') AND id IN (SELECT a2.id FROM alerts a2 JOIN credentials c ON c.item_id = a2.item_id WHERE c.email LIKE '%@northwindfinancial.example') LIMIT 1").get() as { id: string };
    const detail = j(await get(`/api/v1/alerts/${a.id}`));
    expect(detail.identityCandidates.length).toBeGreaterThan(0);
    const lookup = j(await send('POST', `/api/v1/alerts/${a.id}/identity`, { action: 'lookup' }));
    expect(lookup.results[0].found).toBe(true);
    const revoke = j(await send('POST', `/api/v1/alerts/${a.id}/identity`, { action: 'revoke_sessions' }));
    expect(revoke.results.some((r: any) => r.performed === 'revoke_sessions' && r.user.activeSessions === 0)).toBe(true);
    const after = j(await get(`/api/v1/alerts/${a.id}`));
    expect(after.events.some((e: any) => e.type === 'identity_action')).toBe(true);
    expect(after.credentials.some((c: any) => c.identity_status === 'sessions_revoked')).toBe(true);
  });
});

describe('assets and matching', () => {
  it('creates an asset, backfills history, previews, and rejects bad input', async () => {
    const bad = await send('POST', '/api/v1/assets', { type: 'domain', value: 'not a domain' });
    expect(bad.statusCode).toBe(400);
    const preview = j(await send('POST', '/api/v1/assets/preview', { type: 'keyword', value: 'escrow' }));
    expect(preview.count).toBeGreaterThan(0);
    const res = await send('POST', '/api/v1/assets', { type: 'keyword', value: 'escrow', label: 'Escrow chatter' });
    expect(res.statusCode).toBe(201);
    const body = j(res);
    expect(body.backfilled).toBeGreaterThan(0);
    expect((await send('POST', '/api/v1/assets', { type: 'keyword', value: 'escrow' })).statusCode).toBe(409);
    expect(j(await get(`/api/v1/alerts?asset_id=${body.asset.id}`)).total).toBe(body.backfilled);
    const imp = j(await send('POST', '/api/v1/assets/import', { csv: 'type,value,label\ndomain,imported.example,Imported\nbin,12,bad' }));
    expect(imp.results.map((r: any) => r.ok)).toEqual([true, false]);
    expect((await send('DELETE', `/api/v1/assets/${body.asset.id}`)).statusCode).toBe(200);
  });

  it('matches new items live and notifies configured channels', async () => {
    const source = db.prepare("SELECT * FROM sources WHERE type = 'forum' LIMIT 1").get() as SourceRow;
    const before = (db.prepare('SELECT COUNT(*) c FROM alerts').get() as { c: number }).c;
    const r = ingestItem(db, source, { externalId: 'live-1', kind: 'access_sale', title: '[SELL] VPN access finance', content: 'Access to nwf-online[.]example, domain admin, $5000', author: 'v0idbroker', publishedAt: new Date().toISOString(), metadata: { price: 5000 } });
    expect(r.alertIds.length).toBeGreaterThan(0);
    expect((db.prepare('SELECT COUNT(*) c FROM alerts').get() as { c: number }).c).toBeGreaterThan(before);
    const pending = db.prepare("SELECT COUNT(*) c FROM deliveries WHERE status = 'pending'").get() as { c: number };
    expect(pending.c).toBeGreaterThan(0);
  });
});

describe('search engine', () => {
  it('supports free text with snippets and facets', async () => {
    const r = j(await get('/api/v1/search?q=stealer+logs'));
    expect(r.total).toBeGreaterThan(0);
    expect(r.items[0].snippet).toContain('<mark>');
    expect(r.facets.kinds.length).toBeGreaterThan(0);
    expect(r.items[0].snippet).not.toMatch(/<script/i);
  });

  it('supports indicator operators for domain, bin, iban, ssn and email', async () => {
    expect(j(await get('/api/v1/search?q=domain:northwindfinancial.example')).total).toBeGreaterThan(0);
    expect(j(await get('/api/v1/search?q=bin:411111')).total).toBeGreaterThan(0);
    const ibanValue = (db.prepare("SELECT value FROM indicators WHERE type = 'iban' LIMIT 1").get() as { value: string }).value;
    expect(j(await get('/api/v1/search?q=' + encodeURIComponent('iban:"' + ibanValue.replace(/(.{4})/g, '$1 ').trim() + '"'))).total).toBeGreaterThan(0);
    const ssn = j(await get('/api/v1/search?q=ssn:078-05-1120'));
    expect(ssn.total).toBeGreaterThan(0);
    const email = (db.prepare("SELECT email FROM credentials WHERE email LIKE '%@northwindfinancial.example' LIMIT 1").get() as { email: string }).email;
    const em = j(await get('/api/v1/search?q=email:' + email));
    expect(em.total).toBeGreaterThan(0);
    expect(j(await get('/api/v1/search?q=domain:no-such-domain.example')).total).toBe(0);
  });

  it('combines operators, exclusions and filters, and exports', async () => {
    const r = j(await get('/api/v1/search?q=kind:access_sale+rdp+-citrix'));
    expect(r.items.every((i: any) => i.kind === 'access_sale')).toBe(true);
    expect(r.items.every((i: any) => !/citrix/i.test(i.snippet))).toBe(true);
    const csv = await get('/api/v1/search/export?q=kind:card_dump');
    expect(csv.body.split('\n').length).toBeGreaterThan(5);
    const injection = j(await get('/api/v1/search?q=' + encodeURIComponent('"unbalanced OR ) NEAR(')));
    expect(injection.total).toBeGreaterThanOrEqual(0);
  });

  it('renders a listing snapshot', async () => {
    const id = j(await get('/api/v1/search?q=kind:access_sale')).items[0].id;
    const svg = await get(`/api/v1/items/${id}/snapshot.svg`);
    expect(svg.headers['content-type']).toMatch(/svg/);
    expect(svg.body).toContain('<svg');
  });
});

describe('exposures, actors, ransomware', () => {
  it('lists organisation credentials with masking and summary', async () => {
    const s = j(await get('/api/v1/exposures/summary'));
    expect(s.orgCredentials).toBeGreaterThan(0);
    const c = j(await get('/api/v1/exposures/credentials?has_cookies=true'));
    expect(c.items.length).toBeGreaterThan(0);
    expect(c.items.every((x: any) => x.has_cookies && !('password_enc' in x))).toBe(true);
    const cards = j(await get('/api/v1/exposures/cards'));
    expect(cards.items.every((x: any) => ['411111', '555555'].includes(x.bin))).toBe(true);
    expect(cards.items[0].pan_masked).toMatch(/\*{6}/);
  });

  it('serves threat actor profiles', async () => {
    const list = j(await get('/api/v1/actors?sort=activity'));
    expect(list.items.length).toBeGreaterThan(10);
    const a = j(await get(`/api/v1/actors/${list.items[0].id}`));
    expect(a.actor.ttps).toBeDefined();
    expect(a.recent.length).toBeGreaterThan(0);
  });

  it('serves ransomware tracker data', async () => {
    const o = j(await get('/api/v1/ransomware/overview?days=30'));
    expect(o.total).toBeGreaterThan(20);
    expect(o.timeline).toHaveLength(30);
    const v = j(await get(`/api/v1/ransomware/victims?group=${o.groups[0].name}`));
    expect(v.items.every((x: any) => x.group_name === o.groups[0].name)).toBe(true);
    expect(j(await get('/api/v1/ransomware/victims?matched=true')).total).toBeGreaterThan(0);
  });
});

describe('response workflow, reports and integrations', () => {
  it('moves a takedown request through its state machine', async () => {
    const alert = j(await get('/api/v1/alerts?category=access_sale&pageSize=1')).items[0];
    const created = await send('POST', '/api/v1/requests', { kind: 'takedown', alert_id: alert.id, title: alert.title });
    expect(created.statusCode).toBe(201);
    const rq = j(created).request;
    expect(rq.notice).toContain('Abuse report');
    expect((await send('PATCH', `/api/v1/requests/${rq.id}`, { status: 'completed' })).statusCode).toBe(400);
    expect((await send('PATCH', `/api/v1/requests/${rq.id}`, { status: 'submitted' })).statusCode).toBe(200);
    expect((await send('PATCH', `/api/v1/requests/${rq.id}`, { status: 'in_progress', comment: 'provider acknowledged' })).statusCode).toBe(200);
    expect((await send('PATCH', `/api/v1/requests/${rq.id}`, { status: 'completed' })).statusCode).toBe(200);
    const d = j(await get(`/api/v1/requests/${rq.id}`));
    expect(d.events.length).toBeGreaterThanOrEqual(4);
    expect(j(await get(`/api/v1/alerts/${alert.id}`)).events.some((e: any) => e.type === 'request')).toBe(true);
  });

  it('generates and exports reports', async () => {
    for (const type of ['executive', 'credentials', 'ransomware', 'actors']) {
      const res = await send('POST', '/api/v1/reports', { type, days: 30 });
      expect(res.statusCode).toBe(201);
      const id = j(res).id;
      const r = j(await get(`/api/v1/reports/${id}`));
      expect(r.content.kpis.length).toBeGreaterThan(0);
      expect(r.content.sections.length).toBeGreaterThan(0);
      const html = await get(`/api/v1/reports/${id}/export?format=html`);
      expect(html.body).toContain('<!doctype html>');
      expect((await get(`/api/v1/reports/${id}/export?format=csv`)).body).toContain('KPI,Value');
    }
  });

  it('delivers signed webhooks to a real endpoint with retry bookkeeping', async () => {
    const received: { body: string; sig: string }[] = [];
    const srv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => { received.push({ body, sig: String(req.headers['x-umbra-signature']) }); res.end('ok'); });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as AddressInfo).port;
    const created = j(await send('POST', '/api/v1/channels', { type: 'webhook', name: 'test hook', config: { url: `http://127.0.0.1:${port}/h`, secret: 's3cret' }, min_severity: 'info' }));
    const test = j(await send('POST', `/api/v1/channels/${created.id}/test`));
    expect(test.ok).toBe(true);
    const expected = 'sha256=' + crypto.createHmac('sha256', 's3cret').update(received[0].body).digest('hex');
    expect(received[0].sig).toBe(expected);
    const channels = j(await get('/api/v1/channels')).items;
    expect(JSON.stringify(channels)).not.toContain('s3cret');
    await processDeliveries(db);
    const delivered = db.prepare("SELECT COUNT(*) c FROM deliveries WHERE channel_id = ? AND status = 'delivered'").get(created.id) as { c: number };
    expect(delivered.c).toBeGreaterThan(0);
    srv.close();

    await send('PATCH', `/api/v1/channels/${created.id}`, { config: { url: 'http://127.0.0.1:1/unreachable', secret: '••••••••' } });
    const bad = j(await send('POST', `/api/v1/channels/${created.id}/test`));
    expect(bad.ok).toBe(false);
    await send('DELETE', `/api/v1/channels/${created.id}`);
  });

  it('manages API keys and accepts pushed items through the ingest API', async () => {
    const key = j(await send('POST', '/api/v1/api-keys', { name: 'bridge', role: 'analyst' })).key as string;
    expect(key.startsWith('umb_')).toBe(true);
    const source = db.prepare("SELECT id FROM sources WHERE type = 'irc' LIMIT 1").get() as { id: string };
    const payload = { source_id: source.id, items: [{ externalId: 'push-1', kind: 'chatter', title: 'selling dump of northwindfinancial.example staff', content: 'northwindfinancial.example staff list', author: 'x_pusher' }] };
    const noAuth = await app.inject({ method: 'POST', url: '/api/v1/ingest', payload });
    expect(noAuth.statusCode).toBe(401);
    const ok = await app.inject({ method: 'POST', url: '/api/v1/ingest', payload, headers: { 'x-api-key': key } });
    expect(j(ok)).toMatchObject({ created: 1, duplicates: 0 });
    expect(j(ok).alerts).toBeGreaterThan(0);
    expect(j(await app.inject({ method: 'POST', url: '/api/v1/ingest', payload, headers: { 'x-api-key': key } })).duplicates).toBe(1);
    const keys = j(await get('/api/v1/api-keys')).items;
    expect(JSON.stringify(keys)).not.toContain(key);
    const revoke = await send('DELETE', `/api/v1/api-keys/${keys.find((k: any) => k.name === 'bridge').id}`);
    expect(revoke.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/v1/alerts', headers: { 'x-api-key': key } })).statusCode).toBe(401);
  });

  it('exposes sources and connector catalogue, masking secrets', async () => {
    const connectors = j(await get('/api/v1/sources/connectors')).items;
    expect(connectors.map((c: any) => c.id)).toEqual(expect.arrayContaining(['ransomware_live', 'hibp', 'telegram_public', 'tor_crawler', 'irc', 'discord_bot', 'rss', 'demo']));
    const created = await send('POST', '/api/v1/sources', { name: 'My Discord', type: 'discord', connector: 'discord_bot', config: { botToken: 'super-secret-token', channelIds: '123456' }, enabled: false });
    expect(created.statusCode).toBe(201);
    expect(created.body).not.toContain('super-secret-token');
    const run = j(await send('POST', `/api/v1/sources/${j(created).source.id}/run`));
    expect(run.status).toBe('error');
  });
});
