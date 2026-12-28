import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../db.js';
import { requireRole } from '../auth.js';
import { generateReport, REPORT_TYPES, reportToCsv, reportToHtml, saveReport, type ReportContent } from '../reports.js';
import { id, nowIso, parseJson } from '../util.js';
import { actorName, type Ctx } from './util.js';

export function registerReports(app: FastifyInstance, { db }: Ctx) {
  const all = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).all(...p) as T[];
  const one = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).get(...p) as T;

  app.get('/api/v1/reports', async () => ({
    types: REPORT_TYPES,
    items: all('SELECT id, type, title, params, created_by, created_at FROM reports ORDER BY created_at DESC LIMIT 100').map((r) => ({ ...r, params: parseJson(r.params, {}) })),
    schedules: all('SELECT * FROM report_schedules ORDER BY created_at').map((s) => ({ ...s, enabled: !!s.enabled, channel_ids: parseJson(s.channel_ids, []) })),
  }));

  app.post('/api/v1/reports', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const b = z.object({ type: z.enum(['executive', 'credentials', 'ransomware', 'actors']), days: z.number().int().min(1).max(365).default(30) }).parse(req.body);
    const content = generateReport(db, b.type, { days: b.days });
    const rid = saveReport(db, b.type, content, { days: b.days }, actorName(req));
    audit(db, actorName(req), 'report_generated', rid, b);
    return reply.code(201).send({ id: rid });
  });

  const load = (rid: string): { row: any; content: ReportContent } | null => {
    const row = one('SELECT * FROM reports WHERE id = ?', rid);
    return row ? { row, content: JSON.parse(row.content) } : null;
  };

  app.get<{ Params: { id: string } }>('/api/v1/reports/:id', async (req, reply) => {
    const r = load(req.params.id);
    if (!r) return reply.code(404).send({ error: 'Report not found' });
    return { id: r.row.id, createdAt: r.row.created_at, createdBy: r.row.created_by, content: r.content };
  });

  app.get<{ Params: { id: string }; Querystring: { format?: string } }>('/api/v1/reports/:id/export', async (req, reply) => {
    const r = load(req.params.id);
    if (!r) return reply.code(404).send({ error: 'Report not found' });
    const safe = r.content.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    audit(db, actorName(req), 'report_exported', r.row.id, { format: req.query.format });
    if (req.query.format === 'csv') return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${safe}.csv"`).send(reportToCsv(r.content));
    if (req.query.format === 'json') return reply.header('content-disposition', `attachment; filename="${safe}.json"`).send(r.content);
    return reply.header('content-type', 'text/html; charset=utf-8').header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'").header('content-disposition', `attachment; filename="${safe}.html"`).send(reportToHtml(r.content));
  });

  app.delete<{ Params: { id: string } }>('/api/v1/reports/:id', { preHandler: requireRole('analyst') }, async (req) => {
    db.prepare('DELETE FROM reports WHERE id = ?').run(req.params.id);
    return { ok: true };
  });

  app.post('/api/v1/report-schedules', { preHandler: requireRole('admin') }, async (req, reply) => {
    const b = z.object({ type: z.enum(['executive', 'credentials', 'ransomware', 'actors']), frequency: z.enum(['daily', 'weekly', 'monthly']), period_days: z.number().int().min(1).max(365).default(7), channel_ids: z.array(z.string()).default([]) }).parse(req.body);
    const sid = id('sch_');
    db.prepare('INSERT INTO report_schedules(id, type, frequency, period_days, channel_ids, created_at) VALUES(?,?,?,?,?,?)').run(sid, b.type, b.frequency, b.period_days, JSON.stringify(b.channel_ids), nowIso());
    return reply.code(201).send({ id: sid });
  });
  app.delete<{ Params: { id: string } }>('/api/v1/report-schedules/:id', { preHandler: requireRole('admin') }, async (req) => {
    db.prepare('DELETE FROM report_schedules WHERE id = ?').run(req.params.id);
    return { ok: true };
  });
  app.patch<{ Params: { id: string } }>('/api/v1/report-schedules/:id', { preHandler: requireRole('admin') }, async (req) => {
    const b = z.object({ enabled: z.boolean() }).parse(req.body);
    db.prepare('UPDATE report_schedules SET enabled = ? WHERE id = ?').run(b.enabled ? 1 : 0, req.params.id);
    return { ok: true };
  });
}
