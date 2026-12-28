import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../db.js';
import { requireRole } from '../auth.js';
import { ALERT_CATEGORIES, ALERT_STATUSES } from '../types.js';
import { id, nowIso, parseJson, SEVERITIES } from '../util.js';
import { runIdentityAction, type IdentityAction } from '../identity.js';
import { enqueue, alertPayload, processDeliveries } from '../notify/index.js';
import { publish } from '../events.js';
import { csvEscape } from '../reports.js';
import { actorName, credentialDisplay, like, paging, sendCsv, serializeCredential, type Ctx } from './util.js';

function filters(q: Record<string, string | undefined>) {
  const where: string[] = [];
  const p: unknown[] = [];
  const multi = (col: string, v?: string) => {
    const vals = (v ?? '').split(',').filter(Boolean);
    if (vals.length) {
      where.push(`${col} IN (${vals.map(() => '?').join(',')})`);
      p.push(...vals);
    }
  };
  if (q.status === 'open') where.push("a.status IN ('new','in_review','escalated')");
  else multi('a.status', q.status);
  multi('a.severity', q.severity);
  multi('a.category', q.category);
  multi('a.asset_id', q.asset_id);
  multi('a.source_id', q.source_id);
  multi('a.actor_id', q.actor_id);
  if (q.assignee === 'unassigned') where.push('a.assignee_id IS NULL');
  else if (q.assignee) {
    where.push('a.assignee_id = ?');
    p.push(q.assignee);
  }
  if (q.from) {
    where.push('a.created_at >= ?');
    p.push(q.from);
  }
  if (q.to) {
    where.push('a.created_at <= ?');
    p.push(q.to);
  }
  if (q.q) {
    where.push("(a.title LIKE ? ESCAPE '\\' OR a.summary LIKE ? ESCAPE '\\' OR ('DWM-' || a.number) LIKE ? ESCAPE '\\')");
    p.push(like(q.q), like(q.q), like(q.q));
  }
  return { where: where.length ? 'WHERE ' + where.join(' AND ') : '', p };
}

const SORTS: Record<string, string> = { created: 'a.created_at DESC', score: 'a.score DESC, a.created_at DESC', severity: 'a.score DESC', oldest: 'a.created_at ASC' };

export function registerAlerts(app: FastifyInstance, { db, fetchImpl }: Ctx) {
  const BASE = `SELECT a.*, s.name AS source_name, s.type AS source_type, ast.value AS asset_value, ast.type AS asset_type, ast.label AS asset_label, ta.handle AS actor_handle, u.name AS assignee_name
    FROM alerts a LEFT JOIN sources s ON s.id = a.source_id JOIN assets ast ON ast.id = a.asset_id LEFT JOIN threat_actors ta ON ta.id = a.actor_id LEFT JOIN users u ON u.id = a.assignee_id`;

  const mapRow = (r: any) => ({ ...r, matched: parseJson(r.matched, []), score_breakdown: parseJson(r.score_breakdown, []) });

  app.get<{ Querystring: Record<string, string> }>('/api/v1/alerts', async (req) => {
    const { where, p } = filters(req.query);
    const { page, pageSize, offset } = paging(req.query);
    const total = (db.prepare(`SELECT COUNT(*) c FROM alerts a ${where}`).get(...p) as { c: number }).c;
    const rows = db.prepare(`${BASE} ${where} ORDER BY ${SORTS[req.query.sort ?? 'created'] ?? SORTS.created} LIMIT ? OFFSET ?`).all(...p, pageSize, offset);
    const counts = db.prepare(`SELECT a.status, COUNT(*) n FROM alerts a ${filters({ ...req.query, status: undefined }).where} GROUP BY a.status`).all(...filters({ ...req.query, status: undefined }).p);
    return { total, page, pageSize, items: rows.map(mapRow), statusCounts: counts };
  });

  app.get<{ Querystring: Record<string, string> }>('/api/v1/alerts/export.csv', async (req, reply) => {
    const { where, p } = filters(req.query);
    const rows = db.prepare(`${BASE} ${where} ORDER BY a.created_at DESC LIMIT 20000`).all(...p) as any[];
    const header = ['ref', 'created_at', 'severity', 'score', 'status', 'category', 'title', 'asset', 'source', 'actor', 'assignee'];
    const lines = [header.join(',')].concat(rows.map((r) => [`DWM-${r.number}`, r.created_at, r.severity, r.score, r.status, r.category, r.title, `${r.asset_type}:${r.asset_value}`, r.source_name, r.actor_handle, r.assignee_name].map(csvEscape).join(',')));
    audit(db, actorName(req), 'export_alerts', undefined, { count: rows.length });
    return sendCsv(reply, 'umbra-alerts.csv', lines.join('\n'));
  });

  app.get<{ Params: { id: string } }>('/api/v1/alerts/:id', async (req, reply) => {
    const a = db.prepare(`${BASE} WHERE a.id = ? OR a.number = ?`).get(req.params.id, Number(req.params.id) || -1) as any;
    if (!a) return reply.code(404).send({ error: 'Alert not found' });
    const item = db.prepare('SELECT i.*, s.name source_name, s.type source_type, s.onion source_onion FROM items i JOIN sources s ON s.id = i.source_id WHERE i.id = ?').get(a.item_id) as any;
    const mode = credentialDisplay(db, req.user);
    const creds = (db.prepare('SELECT * FROM credentials WHERE item_id = ? ORDER BY has_cookies DESC, captured_at DESC LIMIT 500').all(a.item_id) as any[]).map((c) => serializeCredential(c, mode));
    if (mode === 'clear' && creds.length) audit(db, actorName(req), 'credentials_revealed', a.id, { count: creds.length });
    const cards = db.prepare('SELECT * FROM cards WHERE item_id = ?').all(a.item_id);
    const victim = db.prepare('SELECT * FROM ransomware_victims WHERE item_id = ?').get(a.item_id);
    const indicators = db.prepare('SELECT type, value FROM indicators WHERE item_id = ? LIMIT 200').all(a.item_id);
    const actor = a.actor_id ? db.prepare('SELECT id, handle, kind, risk, reputation, country FROM threat_actors WHERE id = ?').get(a.actor_id) : null;
    const events = db.prepare('SELECT * FROM alert_events WHERE alert_id = ? ORDER BY at, id').all(a.id);
    const requests = db.prepare('SELECT id, number, kind, title, status FROM response_requests WHERE alert_id = ? ORDER BY created_at DESC').all(a.id);
    const deliveries = db.prepare("SELECT d.id, d.status, d.attempts, d.created_at, d.error, c.name channel_name, c.type channel_type FROM deliveries d JOIN channels c ON c.id = d.channel_id WHERE d.kind = 'alert' AND d.ref_id = ? ORDER BY d.created_at DESC").all(a.id);
    const orgEmails = new Set<string>();
    const domains = (db.prepare("SELECT value FROM assets WHERE type = 'domain'").all() as { value: string }[]).map((r) => r.value);
    const vipEmails = (db.prepare("SELECT config FROM assets WHERE type = 'vip'").all() as { config: string }[]).flatMap((r) => parseJson<{ emails?: string[] }>(r.config, {}).emails ?? []);
    for (const c of creds) if (c.email && (domains.some((d) => c.email.endsWith('@' + d)) || vipEmails.includes(c.email))) orgEmails.add(c.email);
    return {
      alert: mapRow(a), item: item && { ...item, metadata: parseJson(item.metadata, {}) }, credentials: creds, cards, victim, indicators, actor, events: events.map((e: any) => ({ ...e, meta: parseJson(e.meta, null) })),
      requests, deliveries, identityCandidates: [...orgEmails], credentialDisplay: mode,
    };
  });

  const patchSchema = z.object({
    status: z.enum(ALERT_STATUSES).optional(),
    assignee_id: z.string().nullable().optional(),
    severity: z.enum(SEVERITIES).optional(),
    note: z.string().max(2000).optional(),
  });

  function applyPatch(alertId: string, patch: z.infer<typeof patchSchema>, actor: string) {
    const a = db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId) as any;
    if (!a) return null;
    const now = nowIso();
    if (patch.status && patch.status !== a.status) {
      const resolved = patch.status === 'resolved' || patch.status === 'false_positive';
      db.prepare('UPDATE alerts SET status = ?, resolved_at = ?, updated_at = ? WHERE id = ?').run(patch.status, resolved ? now : null, now, alertId);
      db.prepare('INSERT INTO alert_events(alert_id, type, actor, body, meta, at) VALUES(?,?,?,?,?,?)').run(alertId, 'status_change', actor, patch.note ?? null, JSON.stringify({ from: a.status, to: patch.status }), now);
      publish({ type: 'alert.updated', id: alertId, status: patch.status });
    } else if (patch.note) {
      db.prepare('INSERT INTO alert_events(alert_id, type, actor, body, at) VALUES(?,?,?,?,?)').run(alertId, 'comment', actor, patch.note, now);
    }
    if (patch.assignee_id !== undefined && patch.assignee_id !== a.assignee_id) {
      const u = patch.assignee_id ? (db.prepare('SELECT name FROM users WHERE id = ?').get(patch.assignee_id) as { name: string } | undefined) : null;
      db.prepare('UPDATE alerts SET assignee_id = ?, updated_at = ? WHERE id = ?').run(patch.assignee_id, now, alertId);
      db.prepare('INSERT INTO alert_events(alert_id, type, actor, body, meta, at) VALUES(?,?,?,?,?,?)').run(alertId, 'assign', actor, u ? `Assigned to ${u.name}` : 'Unassigned', JSON.stringify({ to: patch.assignee_id }), now);
    }
    if (patch.severity && patch.severity !== a.severity) {
      db.prepare('UPDATE alerts SET severity = ?, updated_at = ? WHERE id = ?').run(patch.severity, now, alertId);
      db.prepare('INSERT INTO alert_events(alert_id, type, actor, body, meta, at) VALUES(?,?,?,?,?,?)').run(alertId, 'severity_change', actor, `Severity ${a.severity} -> ${patch.severity}`, JSON.stringify({ from: a.severity, to: patch.severity }), now);
    }
    return db.prepare('SELECT * FROM alerts WHERE id = ?').get(alertId);
  }

  app.patch<{ Params: { id: string } }>('/api/v1/alerts/:id', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const patch = patchSchema.parse(req.body);
    const res = applyPatch(req.params.id, patch, actorName(req));
    if (!res) return reply.code(404).send({ error: 'Alert not found' });
    return { alert: res };
  });

  app.post<{ Params: { id: string } }>('/api/v1/alerts/:id/comments', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const { body } = z.object({ body: z.string().min(1).max(4000) }).parse(req.body);
    if (!db.prepare('SELECT 1 FROM alerts WHERE id = ?').get(req.params.id)) return reply.code(404).send({ error: 'Alert not found' });
    db.prepare('INSERT INTO alert_events(alert_id, type, actor, body, at) VALUES(?,?,?,?,?)').run(req.params.id, 'comment', actorName(req), body, nowIso());
    return { ok: true };
  });

  app.post('/api/v1/alerts/bulk', { preHandler: requireRole('analyst') }, async (req) => {
    const body = z.object({ ids: z.array(z.string()).min(1).max(500) }).merge(patchSchema).parse(req.body);
    const { ids, ...patch } = body;
    let n = 0;
    db.transaction(() => {
      for (const aid of ids) if (applyPatch(aid, patch, actorName(req))) n++;
    })();
    audit(db, actorName(req), 'bulk_update_alerts', undefined, { count: n, patch });
    return { updated: n };
  });

  app.post<{ Params: { id: string } }>('/api/v1/alerts/:id/identity', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const body = z.object({ action: z.enum(['lookup', 'revoke_sessions', 'force_password_reset', 'disable_account']), email: z.string().email().optional() }).parse(req.body);
    const a = db.prepare('SELECT * FROM alerts WHERE id = ?').get(req.params.id) as any;
    if (!a) return reply.code(404).send({ error: 'Alert not found' });
    let emails: string[];
    if (body.email) emails = [body.email];
    else {
      const rows = db.prepare('SELECT DISTINCT email FROM credentials WHERE item_id = ? AND email IS NOT NULL').all(a.item_id) as { email: string }[];
      const domains = (db.prepare("SELECT value FROM assets WHERE type = 'domain'").all() as { value: string }[]).map((r) => r.value);
      emails = rows.map((r) => r.email).filter((e) => domains.some((d) => e.endsWith('@' + d)));
    }
    if (!emails.length) return reply.code(400).send({ error: 'No organisation accounts found in this alert' });
    const results = [];
    for (const email of emails) {
      try {
        const r = await runIdentityAction(db, email, body.action as IdentityAction, fetchImpl);
        results.push(r);
        const status = !r.found ? 'not_found' : body.action === 'revoke_sessions' ? 'sessions_revoked' : body.action === 'force_password_reset' ? 'reset_required' : body.action === 'disable_account' ? 'disabled' : 'verified';
        db.prepare('UPDATE credentials SET identity_status = ? WHERE item_id = ? AND email = ?').run(status, a.item_id, email);
      } catch (e: any) {
        results.push({ email, found: false, message: `Identity provider error: ${e.message}` });
      }
    }
    if (body.action !== 'lookup') {
      db.prepare('INSERT INTO alert_events(alert_id, type, actor, body, meta, at) VALUES(?,?,?,?,?,?)').run(a.id, 'identity_action', actorName(req), `${body.action.replace(/_/g, ' ')} on ${results.length} account(s)`, JSON.stringify(results.map((r) => ({ email: r.email, message: r.message }))), nowIso());
      audit(db, actorName(req), `identity_${body.action}`, a.id, { accounts: results.length });
    }
    return { results };
  });

  app.post<{ Params: { id: string } }>('/api/v1/alerts/:id/notify', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const { channel_id } = z.object({ channel_id: z.string() }).parse(req.body);
    const payload = alertPayload(db, req.params.id);
    if (!payload) return reply.code(404).send({ error: 'Alert not found' });
    if (!db.prepare('SELECT 1 FROM channels WHERE id = ?').get(channel_id)) return reply.code(404).send({ error: 'Channel not found' });
    enqueue(db, channel_id, 'alert', req.params.id, payload);
    db.prepare('INSERT INTO alert_events(alert_id, type, actor, body, at) VALUES(?,?,?,?,?)').run(req.params.id, 'notify', actorName(req), 'Manually sent to an integration channel', nowIso());
    await processDeliveries(db, fetchImpl);
    return { ok: true };
  });

  app.get('/api/v1/alerts-meta', async () => ({
    statuses: ALERT_STATUSES, severities: SEVERITIES, categories: ALERT_CATEGORIES,
    users: db.prepare('SELECT id, name, email, role FROM users WHERE disabled = 0 ORDER BY name').all(),
  }));
  void id;
}
