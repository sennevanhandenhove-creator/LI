import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../db.js';
import { requireRole } from '../auth.js';
import { ASSET_TYPES, type AssetConfig, type AssetRow } from '../types.js';
import { validateAssetValue } from '../matching.js';
import { backfillAsset, previewAsset } from '../pipeline.js';
import { normalizeDomain } from '../indicators.js';
import { id, nowIso, parseJson } from '../util.js';
import { actorName, type Ctx } from './util.js';

const cfgSchema = z.object({
  sourceTypes: z.array(z.string()).max(20).optional(),
  sourceIds: z.array(z.string()).max(100).optional(),
  excludes: z.array(z.string().max(200)).max(50).optional(),
  regex: z.boolean().optional(),
  aliases: z.array(z.string().max(200)).max(50).optional(),
  emails: z.array(z.string().max(200)).max(50).optional(),
  phones: z.array(z.string().max(50)).max(20).optional(),
  sector: z.string().max(100).optional(),
});

const assetSchema = z.object({
  type: z.enum(ASSET_TYPES as [string, ...string[]]),
  value: z.string().min(1).max(300),
  label: z.string().max(200).nullable().optional(),
  enabled: z.boolean().optional(),
  severity_boost: z.number().int().min(-30).max(30).optional(),
  config: cfgSchema.optional(),
  notes: z.string().max(2000).nullable().optional(),
});

function normalizeValue(type: string, value: string): string {
  const v = value.trim();
  if (type === 'domain') return normalizeDomain(v);
  if (type === 'swift') return v.toUpperCase();
  if (type === 'iban') return v.replace(/\s+/g, '').toUpperCase();
  if (type === 'bin') return v.replace(/\D/g, '');
  return v;
}

export function registerAssets(app: FastifyInstance, { db }: Ctx) {
  const view = (a: any) => ({ ...a, enabled: !!a.enabled, config: parseJson<AssetConfig>(a.config, {}) });

  app.get('/api/v1/assets', async () => {
    const rows = db.prepare(`SELECT a.*, (SELECT COUNT(*) FROM alerts x WHERE x.asset_id = a.id) AS alert_count,
      (SELECT COUNT(*) FROM alerts x WHERE x.asset_id = a.id AND x.status IN ('new','in_review','escalated')) AS open_count,
      (SELECT MAX(created_at) FROM alerts x WHERE x.asset_id = a.id) AS last_alert_at FROM assets a ORDER BY a.type, a.value`).all();
    return { items: rows.map(view), types: ASSET_TYPES };
  });

  app.post('/api/v1/assets', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const body = assetSchema.parse(req.body);
    const value = normalizeValue(body.type, body.value);
    const err = validateAssetValue(body.type, value, body.config ?? {});
    if (err) return reply.code(400).send({ error: err });
    if (db.prepare('SELECT 1 FROM assets WHERE type = ? AND value = ?').get(body.type, value)) return reply.code(409).send({ error: 'This asset is already monitored' });
    const aid = id('ast_');
    const now = nowIso();
    db.prepare('INSERT INTO assets(id, type, value, label, enabled, severity_boost, config, notes, created_by, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
      aid, body.type, value, body.label ?? null, body.enabled === false ? 0 : 1, body.severity_boost ?? 0, JSON.stringify(body.config ?? {}), body.notes ?? null, actorName(req), now, now,
    );
    audit(db, actorName(req), 'asset_created', aid, { type: body.type, value });
    const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get(aid) as AssetRow;
    const backfilled = asset.enabled ? backfillAsset(db, asset) : 0;
    return reply.code(201).send({ asset: view(asset), backfilled });
  });

  app.patch<{ Params: { id: string } }>('/api/v1/assets/:id', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const cur = db.prepare('SELECT * FROM assets WHERE id = ?').get(req.params.id) as AssetRow | undefined;
    if (!cur) return reply.code(404).send({ error: 'Asset not found' });
    const body = assetSchema.partial().parse(req.body);
    const type = body.type ?? cur.type;
    const value = body.value !== undefined ? normalizeValue(type, body.value) : cur.value;
    const config = body.config ?? parseJson<AssetConfig>(cur.config, {});
    const err = validateAssetValue(type, value, config);
    if (err) return reply.code(400).send({ error: err });
    db.prepare('UPDATE assets SET type=?, value=?, label=?, enabled=?, severity_boost=?, config=?, notes=?, updated_at=? WHERE id=?').run(
      type, value, body.label !== undefined ? body.label : cur.label, body.enabled !== undefined ? (body.enabled ? 1 : 0) : cur.enabled,
      body.severity_boost ?? cur.severity_boost, JSON.stringify(config), body.notes !== undefined ? body.notes : cur.notes, nowIso(), cur.id,
    );
    audit(db, actorName(req), 'asset_updated', cur.id);
    return { asset: view(db.prepare('SELECT * FROM assets WHERE id = ?').get(cur.id)) };
  });

  app.delete<{ Params: { id: string } }>('/api/v1/assets/:id', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const n = db.prepare('SELECT COUNT(*) c FROM alerts WHERE asset_id = ?').get(req.params.id) as { c: number };
    const { keepAlerts } = z.object({ keepAlerts: z.string().optional() }).parse(req.query);
    if (n.c && keepAlerts !== 'true') {
      db.prepare('DELETE FROM alert_events WHERE alert_id IN (SELECT id FROM alerts WHERE asset_id = ?)').run(req.params.id);
      db.prepare('DELETE FROM alerts WHERE asset_id = ?').run(req.params.id);
    } else if (n.c) {
      return reply.code(409).send({ error: 'Asset has alerts; disable it instead or delete without keepAlerts' });
    }
    db.prepare('DELETE FROM assets WHERE id = ?').run(req.params.id);
    audit(db, actorName(req), 'asset_deleted', req.params.id);
    return { ok: true };
  });

  app.post('/api/v1/assets/preview', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const body = assetSchema.parse(req.body);
    const value = normalizeValue(body.type, body.value);
    const err = validateAssetValue(body.type, value, body.config ?? {});
    if (err) return reply.code(400).send({ error: err });
    const fake = { id: 'preview', type: body.type, value, label: null, enabled: 1, severity_boost: body.severity_boost ?? 0, config: JSON.stringify(body.config ?? {}), notes: null, created_by: null, created_at: nowIso(), updated_at: nowIso() } as AssetRow;
    return previewAsset(db, fake);
  });

  app.post<{ Params: { id: string } }>('/api/v1/assets/:id/backfill', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const a = db.prepare('SELECT * FROM assets WHERE id = ?').get(req.params.id) as AssetRow | undefined;
    if (!a) return reply.code(404).send({ error: 'Asset not found' });
    return { created: backfillAsset(db, a) };
  });

  app.post('/api/v1/assets/import', { preHandler: requireRole('analyst') }, async (req) => {
    const { csv } = z.object({ csv: z.string().max(200_000) }).parse(req.body);
    const results: { line: number; ok: boolean; message: string }[] = [];
    const lines = csv.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    lines.forEach((line, idx) => {
      const [type, value, label] = line.split(',').map((s) => s.trim());
      if (idx === 0 && type.toLowerCase() === 'type') return;
      try {
        if (!ASSET_TYPES.includes(type as any)) throw new Error(`Unknown type "${type}"`);
        const v = normalizeValue(type, value ?? '');
        const err = validateAssetValue(type, v, {});
        if (err) throw new Error(err);
        if (db.prepare('SELECT 1 FROM assets WHERE type = ? AND value = ?').get(type, v)) throw new Error('Already exists');
        const now = nowIso();
        const aid = id('ast_');
        db.prepare('INSERT INTO assets(id, type, value, label, enabled, config, created_by, created_at, updated_at) VALUES(?,?,?,?,1,?,?,?,?)').run(aid, type, v, label || null, '{}', actorName(req), now, now);
        backfillAsset(db, db.prepare('SELECT * FROM assets WHERE id = ?').get(aid) as AssetRow);
        results.push({ line: idx + 1, ok: true, message: `Added ${type} ${v}` });
      } catch (e: any) {
        results.push({ line: idx + 1, ok: false, message: e.message });
      }
    });
    audit(db, actorName(req), 'assets_imported', undefined, { ok: results.filter((r) => r.ok).length });
    return { results };
  });
}
