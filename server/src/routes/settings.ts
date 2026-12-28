import type { FastifyInstance } from 'fastify';
import crypto from 'node:crypto';
import { z } from 'zod';
import { audit, DEFAULT_SETTINGS, getSetting, setSetting } from '../db.js';
import { requireRole } from '../auth.js';
import { CHANNEL_TYPES, maskChannelConfig, mergeChannelConfig, sendTest, enqueue, processDeliveries } from '../notify/index.js';
import { identitySettings, runIdentityAction } from '../identity.js';
import { hashPassword, id, nowIso, parseJson, sha256, SEVERITIES } from '../util.js';
import { actorName, paging, type Ctx } from './util.js';

const MASK = '••••••••';

export function registerSettings(app: FastifyInstance, { db, fetchImpl }: Ctx) {
  const all = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).all(...p) as T[];
  const one = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).get(...p) as T;
  const admin = requireRole('admin');

  app.get('/api/v1/settings', async () => ({
    settings: Object.fromEntries(Object.keys(DEFAULT_SETTINGS).map((k) => [k, getSetting(db, k, (DEFAULT_SETTINGS as any)[k])])),
  }));

  app.put('/api/v1/settings', { preHandler: admin }, async (req) => {
    const b = z.object({
      credential_display: z.enum(['masked', 'clear']).optional(), retention_days: z.number().int().min(7).max(3650).optional(), organization: z.string().min(1).max(120).optional(),
      auto_notify: z.boolean().optional(), min_alert_score: z.number().int().min(0).max(100).optional(),
    }).parse(req.body);
    for (const [k, v] of Object.entries(b)) if (v !== undefined) setSetting(db, k, v);
    audit(db, actorName(req), 'settings_updated', undefined, b);
    return { ok: true };
  });

  app.get('/api/v1/channels', async () => ({
    items: all('SELECT * FROM channels ORDER BY created_at').map((c) => ({
      ...c, enabled: !!c.enabled, config: maskChannelConfig(parseJson(c.config, {})), categories: parseJson(c.categories, []),
      stats: one("SELECT SUM(status='delivered') ok, SUM(status='failed') failed, SUM(status='pending') pending, MAX(delivered_at) last FROM deliveries WHERE channel_id = ?", c.id),
    })),
    types: CHANNEL_TYPES,
  }));

  const channelSchema = z.object({
    type: z.string(), name: z.string().min(2).max(100), config: z.record(z.any()).default({}), enabled: z.boolean().optional(),
    min_severity: z.enum(SEVERITIES).optional(), categories: z.array(z.string()).optional(),
  });

  app.post('/api/v1/channels', { preHandler: admin }, async (req, reply) => {
    const b = channelSchema.parse(req.body);
    if (!CHANNEL_TYPES.find((t) => t.type === b.type)) return reply.code(400).send({ error: 'Unknown channel type' });
    const cid = id('chn_');
    db.prepare('INSERT INTO channels(id, type, name, config, enabled, min_severity, categories, created_at) VALUES(?,?,?,?,?,?,?,?)').run(cid, b.type, b.name, JSON.stringify(b.config), b.enabled === false ? 0 : 1, b.min_severity ?? 'high', JSON.stringify(b.categories ?? []), nowIso());
    audit(db, actorName(req), 'channel_created', cid, { type: b.type });
    return reply.code(201).send({ id: cid });
  });

  app.patch<{ Params: { id: string } }>('/api/v1/channels/:id', { preHandler: admin }, async (req, reply) => {
    const cur = one('SELECT * FROM channels WHERE id = ?', req.params.id);
    if (!cur) return reply.code(404).send({ error: 'Channel not found' });
    const b = channelSchema.partial().parse(req.body);
    const cfg = b.config ? mergeChannelConfig(parseJson(cur.config, {}), b.config) : parseJson(cur.config, {});
    db.prepare('UPDATE channels SET name=?, config=?, enabled=?, min_severity=?, categories=? WHERE id=?').run(
      b.name ?? cur.name, JSON.stringify(cfg), b.enabled !== undefined ? (b.enabled ? 1 : 0) : cur.enabled, b.min_severity ?? cur.min_severity, b.categories ? JSON.stringify(b.categories) : cur.categories, cur.id,
    );
    audit(db, actorName(req), 'channel_updated', cur.id);
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/v1/channels/:id', { preHandler: admin }, async (req) => {
    db.prepare('DELETE FROM channels WHERE id = ?').run(req.params.id);
    audit(db, actorName(req), 'channel_deleted', req.params.id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/v1/channels/:id/test', { preHandler: admin }, async (req) => sendTest(db, req.params.id, fetchImpl));

  app.get<{ Querystring: Record<string, string> }>('/api/v1/deliveries', async (req) => {
    const { page, pageSize, offset } = paging(req.query, 20);
    const where = req.query.channel_id ? 'WHERE d.channel_id = ?' : '';
    const p = req.query.channel_id ? [req.query.channel_id] : [];
    const total = one(`SELECT COUNT(*) c FROM deliveries d ${where}`, ...p).c;
    const items = all(`SELECT d.id, d.kind, d.ref_id, d.status, d.attempts, d.response, d.error, d.created_at, d.delivered_at, c.name channel_name, c.type channel_type,
      json_extract(d.payload, '$.title') title FROM deliveries d JOIN channels c ON c.id = d.channel_id ${where} ORDER BY d.created_at DESC LIMIT ? OFFSET ?`, ...p, pageSize, offset);
    return { total, page, pageSize, items };
  });

  app.post<{ Params: { id: string } }>('/api/v1/deliveries/:id/retry', { preHandler: admin }, async (req) => {
    db.prepare("UPDATE deliveries SET status='pending', attempts=0, next_attempt_at=? WHERE id = ? AND status = 'failed'").run(nowIso(), req.params.id);
    await processDeliveries(db, fetchImpl);
    return { ok: true };
  });

  app.post('/api/v1/demo/sink', async (req) => {
    db.prepare('INSERT INTO demo_sink(at, headers, body) VALUES(?,?,?)').run(nowIso(), JSON.stringify({ 'x-umbra-event': req.headers['x-umbra-event'], 'x-umbra-signature': req.headers['x-umbra-signature'] }), JSON.stringify(req.body ?? null).slice(0, 20_000));
    return { ok: true };
  });
  app.get('/api/v1/demo/sink', async () => ({ items: all('SELECT * FROM demo_sink ORDER BY id DESC LIMIT 20').map((r) => ({ ...r, headers: parseJson(r.headers, {}), body: parseJson(r.body, null) })) }));

  app.get('/api/v1/api-keys', { preHandler: admin }, async () => ({ items: all('SELECT id, name, prefix, role, created_by, created_at, last_used_at, revoked FROM api_keys ORDER BY created_at DESC') }));
  app.post('/api/v1/api-keys', { preHandler: admin }, async (req, reply) => {
    const b = z.object({ name: z.string().min(2).max(80), role: z.enum(['viewer', 'analyst', 'admin']).default('analyst') }).parse(req.body);
    const key = 'umb_' + crypto.randomBytes(24).toString('base64url');
    const kid = id('key_');
    db.prepare('INSERT INTO api_keys(id, name, prefix, key_hash, role, created_by, created_at) VALUES(?,?,?,?,?,?,?)').run(kid, b.name, key.slice(0, 10), sha256(key), b.role, actorName(req), nowIso());
    audit(db, actorName(req), 'api_key_created', kid, { role: b.role });
    return reply.code(201).send({ id: kid, key });
  });
  app.delete<{ Params: { id: string } }>('/api/v1/api-keys/:id', { preHandler: admin }, async (req) => {
    db.prepare('UPDATE api_keys SET revoked = 1 WHERE id = ?').run(req.params.id);
    audit(db, actorName(req), 'api_key_revoked', req.params.id);
    return { ok: true };
  });

  app.get('/api/v1/users', { preHandler: admin }, async () => ({ items: all('SELECT id, email, name, role, created_at, last_login_at, disabled FROM users ORDER BY created_at') }));
  app.post('/api/v1/users', { preHandler: admin }, async (req, reply) => {
    const b = z.object({ email: z.string().email(), name: z.string().min(2).max(100), role: z.enum(['viewer', 'analyst', 'admin']), password: z.string().min(10).max(200) }).parse(req.body);
    if (one('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE', b.email)) return reply.code(409).send({ error: 'A user with this email already exists' });
    const uid = id('usr_');
    db.prepare('INSERT INTO users(id, email, name, role, password_hash, created_at) VALUES(?,?,?,?,?,?)').run(uid, b.email, b.name, b.role, hashPassword(b.password), nowIso());
    audit(db, actorName(req), 'user_created', uid, { role: b.role });
    return reply.code(201).send({ id: uid });
  });
  app.patch<{ Params: { id: string } }>('/api/v1/users/:id', { preHandler: admin }, async (req, reply) => {
    const b = z.object({ role: z.enum(['viewer', 'analyst', 'admin']).optional(), disabled: z.boolean().optional(), name: z.string().min(2).max(100).optional(), password: z.string().min(10).max(200).optional() }).parse(req.body);
    const u = one('SELECT * FROM users WHERE id = ?', req.params.id);
    if (!u) return reply.code(404).send({ error: 'User not found' });
    if (u.id === req.user?.id && (b.disabled || (b.role && b.role !== 'admin'))) return reply.code(400).send({ error: 'You cannot demote or disable yourself' });
    db.prepare('UPDATE users SET role=?, disabled=?, name=?, password_hash=? WHERE id=?').run(b.role ?? u.role, b.disabled !== undefined ? (b.disabled ? 1 : 0) : u.disabled, b.name ?? u.name, b.password ? hashPassword(b.password) : u.password_hash, u.id);
    if (b.disabled || b.password) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
    audit(db, actorName(req), 'user_updated', u.id, { role: b.role, disabled: b.disabled });
    return { ok: true };
  });

  app.get<{ Querystring: Record<string, string> }>('/api/v1/audit', { preHandler: admin }, async (req) => {
    const { page, pageSize, offset } = paging(req.query, 50);
    return { total: one('SELECT COUNT(*) c FROM audit_log').c, page, pageSize, items: all('SELECT * FROM audit_log ORDER BY id DESC LIMIT ? OFFSET ?', pageSize, offset) };
  });

  app.get('/api/v1/identity', async () => {
    const s = identitySettings(db);
    return { settings: { mode: s.mode, tenantId: s.tenantId ?? '', clientId: s.clientId ?? '', clientSecret: s.clientSecret ? MASK : '' }, directory: all('SELECT * FROM identity_users ORDER BY display_name') };
  });
  app.put('/api/v1/identity', { preHandler: admin }, async (req) => {
    const b = z.object({ mode: z.enum(['mock', 'graph']), tenantId: z.string().max(100).optional(), clientId: z.string().max(100).optional(), clientSecret: z.string().max(300).optional() }).parse(req.body);
    const prev = identitySettings(db);
    setSetting(db, 'identity', { ...b, clientSecret: b.clientSecret === MASK ? prev.clientSecret : b.clientSecret });
    audit(db, actorName(req), 'identity_settings_updated', undefined, { mode: b.mode });
    return { ok: true };
  });
  app.post('/api/v1/identity/lookup', { preHandler: requireRole('analyst') }, async (req) => {
    const b = z.object({ email: z.string().email() }).parse(req.body);
    return runIdentityAction(db, b.email, 'lookup', fetchImpl);
  });
  void enqueue;
}
