import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit } from '../db.js';
import { requireRole } from '../auth.js';
import { ITEM_KINDS, type SourceRow } from '../types.js';
import { ingestItem, loadAssets } from '../pipeline.js';
import { actorName, type Ctx } from './util.js';

const itemSchema = z.object({
  externalId: z.string().min(1).max(250),
  kind: z.enum(ITEM_KINDS as [string, ...string[]]),
  title: z.string().min(1).max(500),
  content: z.string().max(50_000).optional(),
  author: z.string().max(100).optional(),
  url: z.string().max(1000).optional(),
  publishedAt: z.string().datetime().optional(),
  language: z.string().max(10).optional(),
  metadata: z.record(z.any()).optional(),
  credentials: z.array(z.object({
    email: z.string().max(200).optional(), username: z.string().max(200).optional(), domain: z.string().max(200).optional(), url: z.string().max(500).optional(),
    password: z.string().max(200).optional(), hasCookies: z.boolean().optional(), cookieCount: z.number().int().optional(), stealerFamily: z.string().max(60).optional(),
    machineIp: z.string().max(45).optional(), country: z.string().max(3).optional(), os: z.string().max(60).optional(),
  })).max(5000).optional(),
  cards: z.array(z.object({ bin: z.string().regex(/^\d{6,8}$/), last4: z.string().regex(/^\d{4}$/), brand: z.string().optional(), cardType: z.string().optional(), issuer: z.string().optional(), country: z.string().optional(), expiry: z.string().optional(), hasCvv: z.boolean().optional(), price: z.number().optional() })).max(5000).optional(),
});

export function registerIngest(app: FastifyInstance, { db }: Ctx) {
  app.post('/api/v1/ingest', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const body = z.object({ source_id: z.string(), items: z.array(itemSchema).min(1).max(500) }).parse(req.body);
    const source = db.prepare('SELECT * FROM sources WHERE id = ?').get(body.source_id) as SourceRow | undefined;
    if (!source) return reply.code(404).send({ error: 'Source not found' });
    const assets = loadAssets(db);
    let created = 0;
    let duplicates = 0;
    let alerts = 0;
    for (const it of body.items) {
      const r = ingestItem(db, source, it as any, { assets });
      if (r.created) {
        created++;
        alerts += r.alertIds.length;
      } else duplicates++;
    }
    audit(db, actorName(req), 'ingest', source.id, { created, duplicates });
    return { created, duplicates, alerts };
  });
}
