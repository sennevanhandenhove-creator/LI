import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../db.js';
import { requireRole } from '../auth.js';
import { COLLECTORS, SECRET_CONFIG_KEYS } from '../collectors/index.js';
import { runSource } from '../scheduler.js';
import type { SourceRow } from '../types.js';
import { id, nowIso, parseJson } from '../util.js';
import { actorName, type Ctx } from './util.js';

const MASK = '••••••••';

function maskConfig(cfg: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cfg)) out[k] = SECRET_CONFIG_KEYS.has(k) && v ? MASK : v;
  return out;
}

const sourceSchema = z.object({
  name: z.string().min(2).max(120),
  type: z.enum(['forum', 'marketplace', 'stealer_market', 'telegram', 'discord', 'irc', 'paste', 'ransomware_leak', 'news', 'breach_db', 'ingest', 'other']),
  connector: z.string(),
  url: z.string().max(500).nullable().optional(),
  onion: z.boolean().optional(),
  enabled: z.boolean().optional(),
  interval_minutes: z.number().int().min(1).max(10080).optional(),
  description: z.string().max(500).nullable().optional(),
  language: z.string().max(10).nullable().optional(),
  reliability: z.number().int().min(0).max(100).optional(),
  config: z.record(z.any()).optional(),
});

export function registerSources(app: FastifyInstance, { db, fetchImpl }: Ctx) {
  const view = (s: any) => ({ ...s, enabled: !!s.enabled, onion: !!s.onion, synthetic: !!s.synthetic, config: maskConfig(parseJson(s.config, {})) });

  app.get('/api/v1/sources/connectors', async () => ({
    items: Object.values(COLLECTORS).map(({ collect: _c, ...c }) => c),
  }));

  app.get('/api/v1/sources', async () => {
    const rows = db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM alerts a WHERE a.source_id = s.id) alert_count,
      (SELECT MAX(published_at) FROM items i WHERE i.source_id = s.id) last_item_at FROM sources s ORDER BY s.type, s.name`).all();
    const byType = db.prepare('SELECT type, COUNT(*) n, SUM(enabled) enabled, SUM(item_count) items FROM sources GROUP BY type ORDER BY n DESC').all();
    return { items: rows.map(view), byType };
  });

  app.post('/api/v1/sources', { preHandler: requireRole('admin') }, async (req, reply) => {
    const b = sourceSchema.parse(req.body);
    const c = COLLECTORS[b.connector];
    if (!c) return reply.code(400).send({ error: 'Unknown connector' });
    const sid = id('src_');
    db.prepare(`INSERT INTO sources(id, name, type, connector, url, onion, enabled, config, interval_minutes, description, language, reliability, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      sid, b.name, b.type, b.connector, b.url ?? null, b.onion ? 1 : 0, b.enabled === false ? 0 : 1, JSON.stringify({ ...c.defaults, ...(b.config ?? {}) }), b.interval_minutes ?? 60, b.description ?? null, b.language ?? null, b.reliability ?? 50, nowIso(),
    );
    audit(db, actorName(req), 'source_created', sid, { connector: b.connector });
    return reply.code(201).send({ source: view(db.prepare('SELECT * FROM sources WHERE id = ?').get(sid)) });
  });

  app.patch<{ Params: { id: string } }>('/api/v1/sources/:id', { preHandler: requireRole('admin') }, async (req, reply) => {
    const cur = db.prepare('SELECT * FROM sources WHERE id = ?').get(req.params.id) as SourceRow | undefined;
    if (!cur) return reply.code(404).send({ error: 'Source not found' });
    const b = sourceSchema.partial().parse(req.body);
    const prevCfg = parseJson<Record<string, unknown>>(cur.config, {});
    let cfg = prevCfg;
    if (b.config) {
      cfg = { ...b.config };
      for (const k of Object.keys(cfg)) if (SECRET_CONFIG_KEYS.has(k) && cfg[k] === MASK) cfg[k] = prevCfg[k];
    }
    db.prepare('UPDATE sources SET name=?, type=?, url=?, onion=?, enabled=?, config=?, interval_minutes=?, description=?, language=?, reliability=? WHERE id=?').run(
      b.name ?? cur.name, b.type ?? cur.type, b.url !== undefined ? b.url : cur.url, b.onion !== undefined ? (b.onion ? 1 : 0) : cur.onion, b.enabled !== undefined ? (b.enabled ? 1 : 0) : cur.enabled,
      JSON.stringify(cfg), b.interval_minutes ?? cur.interval_minutes, b.description !== undefined ? b.description : cur.description, b.language !== undefined ? b.language : cur.language, b.reliability ?? cur.reliability, cur.id,
    );
    audit(db, actorName(req), 'source_updated', cur.id, { enabled: b.enabled });
    return { source: view(db.prepare('SELECT * FROM sources WHERE id = ?').get(cur.id)) };
  });

  app.delete<{ Params: { id: string } }>('/api/v1/sources/:id', { preHandler: requireRole('admin') }, async (req, reply) => {
    const n = (db.prepare('SELECT COUNT(*) c FROM items WHERE source_id = ?').get(req.params.id) as { c: number }).c;
    if (n) return reply.code(409).send({ error: `Source has ${n} indexed items. Disable it instead.` });
    db.prepare('DELETE FROM sources WHERE id = ?').run(req.params.id);
    audit(db, actorName(req), 'source_deleted', req.params.id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/v1/sources/:id/run', { preHandler: requireRole('analyst') }, async (req, reply) => {
    if (!db.prepare('SELECT 1 FROM sources WHERE id = ?').get(req.params.id)) return reply.code(404).send({ error: 'Source not found' });
    const res = await runSource(db, req.params.id, { fetchImpl });
    audit(db, actorName(req), 'source_run', req.params.id, { status: res.status });
    return res;
  });

  app.get<{ Params: { id: string } }>('/api/v1/sources/:id/runs', async (req) => ({
    items: db.prepare('SELECT * FROM collector_runs WHERE source_id = ? ORDER BY started_at DESC LIMIT 25').all(req.params.id),
  }));
}
