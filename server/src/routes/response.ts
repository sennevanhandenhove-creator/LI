import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, getSetting, DEFAULT_SETTINGS, nextNumber } from '../db.js';
import { requireRole } from '../auth.js';
import { hostOf } from '../indicators.js';
import { id, nowIso } from '../util.js';
import { actorName, type Ctx } from './util.js';

export const REQUEST_KINDS = ['takedown', 'reacquire_logs', 'actor_engagement'] as const;
export const REQUEST_STATUSES = ['draft', 'submitted', 'in_progress', 'completed', 'rejected', 'cancelled'] as const;
const TRANSITIONS: Record<string, string[]> = {
  draft: ['submitted', 'cancelled'],
  submitted: ['in_progress', 'rejected', 'cancelled', 'completed'],
  in_progress: ['completed', 'rejected', 'cancelled'],
  completed: [],
  rejected: ['draft'],
  cancelled: ['draft'],
};

function noticeFor(kind: string, org: string, a: { title?: string; target?: string; host?: string | null; reason?: string }): string {
  if (kind === 'takedown') {
    return `Subject: Abuse report - request for removal of content (${a.host ?? 'unknown host'})

Hello abuse team,

We represent ${org}. The following content hosted on your infrastructure exposes our confidential data and/or infringes our rights:

  URL: ${a.target ?? 'N/A'}
  Summary: ${a.title ?? ''}
  Details: ${a.reason ?? 'Stolen corporate data offered for sale.'}

We request that you remove this content, preserve relevant logs and notify us of the action taken. We are happy to supply further evidence and law-enforcement references on request.

Regards,
${org} Security Team`;
  }
  if (kind === 'reacquire_logs') {
    return `Recovery request: obtain the stealer logs referenced below through an authorised channel so that credentials and sessions can be invalidated and the botnet data preserved for investigation.\n\nReference: ${a.title ?? ''}\nSource: ${a.target ?? 'N/A'}\n\nHandling notes:\n- Acquisition must be performed by the authorised analyst/legal team, never by this platform.\n- Record chain of custody for any data obtained.\n- Prioritise session revocation for affected accounts immediately, independent of acquisition.`;
  }
  return `Engagement brief: verify the claim made by the threat actor described below without disclosing ${org}'s identity.\n\nClaim: ${a.title ?? ''}\nSource: ${a.target ?? 'N/A'}\n\nObjectives:\n- Establish what data the actor actually holds (request proof-of-possession).\n- Assess risk level based on verified findings.\n- Do NOT make payments or commitments; escalate to legal and executive crisis team first.`;
}

export function registerResponse(app: FastifyInstance, { db }: Ctx) {
  const all = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).all(...p) as T[];
  const one = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).get(...p) as T;

  app.get<{ Querystring: Record<string, string> }>('/api/v1/requests', async (req) => {
    const where: string[] = [];
    const p: unknown[] = [];
    for (const k of ['status', 'kind', 'priority'] as const) {
      if (req.query[k]) {
        where.push(`r.${k} = ?`);
        p.push(req.query[k]);
      }
    }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const items = all(`SELECT r.*, a.number alert_number, u.name assignee_name FROM response_requests r LEFT JOIN alerts a ON a.id = r.alert_id LEFT JOIN users u ON u.id = r.assignee_id ${w} ORDER BY r.updated_at DESC LIMIT 300`, ...p);
    const counts = all('SELECT status name, COUNT(*) value FROM response_requests GROUP BY status');
    return { items, counts, kinds: REQUEST_KINDS, statuses: REQUEST_STATUSES };
  });

  app.get<{ Params: { id: string } }>('/api/v1/requests/:id', async (req, reply) => {
    const r = one('SELECT r.*, a.number alert_number, a.title alert_title FROM response_requests r LEFT JOIN alerts a ON a.id = r.alert_id WHERE r.id = ?', req.params.id);
    if (!r) return reply.code(404).send({ error: 'Request not found' });
    return { request: r, events: all('SELECT * FROM request_events WHERE request_id = ? ORDER BY at, id', r.id), transitions: TRANSITIONS[r.status] };
  });

  const createSchema = z.object({
    kind: z.enum(REQUEST_KINDS), alert_id: z.string().nullable().optional(), title: z.string().min(3).max(250), target_url: z.string().max(1000).nullable().optional(),
    provider: z.string().max(200).nullable().optional(), reason: z.string().max(3000).nullable().optional(), priority: z.enum(['low', 'medium', 'high', 'critical']).optional(),
  });

  app.post('/api/v1/requests', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const b = createSchema.parse(req.body);
    let target = b.target_url ?? null;
    let title = b.title;
    if (b.alert_id) {
      const a = one('SELECT a.*, i.url item_url FROM alerts a JOIN items i ON i.id = a.item_id WHERE a.id = ?', b.alert_id);
      if (!a) return reply.code(404).send({ error: 'Alert not found' });
      target = target ?? a.item_url;
      title = title || a.title;
    }
    const host = target ? hostOf(target) : null;
    const org = getSetting(db, 'organization', DEFAULT_SETTINGS.organization);
    const rid = id('req_');
    const now = nowIso();
    db.prepare(`INSERT INTO response_requests(id, number, kind, alert_id, title, target_url, target_host, provider, reason, status, priority, notice, created_by, created_at, updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(rid, nextNumber(db, 'response_requests'), b.kind, b.alert_id ?? null, title, target, host, b.provider ?? null, b.reason ?? null, 'draft', b.priority ?? 'medium',
      noticeFor(b.kind, org, { title, target: target ?? undefined, host, reason: b.reason ?? undefined }), actorName(req), now, now);
    db.prepare('INSERT INTO request_events(request_id, type, actor, body, at) VALUES(?,?,?,?,?)').run(rid, 'created', actorName(req), 'Request drafted', now);
    if (b.alert_id) db.prepare('INSERT INTO alert_events(alert_id, type, actor, body, meta, at) VALUES(?,?,?,?,?,?)').run(b.alert_id, 'request', actorName(req), `${b.kind.replace(/_/g, ' ')} request opened`, JSON.stringify({ request_id: rid }), now);
    audit(db, actorName(req), 'request_created', rid, { kind: b.kind });
    return reply.code(201).send({ request: one('SELECT * FROM response_requests WHERE id = ?', rid) });
  });

  app.patch<{ Params: { id: string } }>('/api/v1/requests/:id', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const b = z.object({
      status: z.enum(REQUEST_STATUSES).optional(), notes: z.string().max(5000).nullable().optional(), notice: z.string().max(8000).optional(), provider: z.string().max(200).nullable().optional(),
      priority: z.enum(['low', 'medium', 'high', 'critical']).optional(), assignee_id: z.string().nullable().optional(), comment: z.string().max(2000).optional(),
    }).parse(req.body);
    const r = one('SELECT * FROM response_requests WHERE id = ?', req.params.id);
    if (!r) return reply.code(404).send({ error: 'Request not found' });
    const now = nowIso();
    if (b.status && b.status !== r.status) {
      if (!TRANSITIONS[r.status].includes(b.status)) return reply.code(400).send({ error: `Cannot move from ${r.status} to ${b.status}` });
      db.prepare('INSERT INTO request_events(request_id, type, actor, body, at) VALUES(?,?,?,?,?)').run(r.id, 'status_change', actorName(req), `${r.status} -> ${b.status}${b.comment ? `: ${b.comment}` : ''}`, now);
      if (r.alert_id) db.prepare('INSERT INTO alert_events(alert_id, type, actor, body, meta, at) VALUES(?,?,?,?,?,?)').run(r.alert_id, 'request', actorName(req), `${r.kind.replace(/_/g, ' ')} request #${r.number} is now ${b.status.replace('_', ' ')}`, JSON.stringify({ request_id: r.id }), now);
    } else if (b.comment) db.prepare('INSERT INTO request_events(request_id, type, actor, body, at) VALUES(?,?,?,?,?)').run(r.id, 'comment', actorName(req), b.comment, now);
    db.prepare('UPDATE response_requests SET status=?, notes=?, notice=?, provider=?, priority=?, assignee_id=?, updated_at=? WHERE id=?').run(
      b.status ?? r.status, b.notes !== undefined ? b.notes : r.notes, b.notice ?? r.notice, b.provider !== undefined ? b.provider : r.provider, b.priority ?? r.priority,
      b.assignee_id !== undefined ? b.assignee_id : r.assignee_id, now, r.id,
    );
    audit(db, actorName(req), 'request_updated', r.id, { status: b.status });
    return { request: one('SELECT * FROM response_requests WHERE id = ?', r.id), transitions: TRANSITIONS[b.status ?? r.status] };
  });
}
