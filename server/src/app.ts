import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { ZodError } from 'zod';
import type { Db } from './db.js';
import { config } from './config.js';
import { registerAuth } from './auth.js';
import type { Ctx } from './routes/util.js';
import { registerDashboard } from './routes/dashboard.js';
import { registerAlerts } from './routes/alerts.js';
import { registerAssets } from './routes/assets.js';
import { registerSearch } from './routes/search.js';
import { registerSources } from './routes/sources.js';
import { registerActors } from './routes/actors.js';
import { registerExposures } from './routes/exposures.js';
import { registerResponse } from './routes/response.js';
import { registerSettings } from './routes/settings.js';
import { registerReports } from './routes/reports.js';
import { registerIngest } from './routes/ingest.js';
import { bus } from './events.js';

export async function buildApp(db: Db, opts: { fetchImpl?: typeof fetch; logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ? { level: 'info' } : false, bodyLimit: 10 * 1024 * 1024 });
  const ctx: Ctx = { db, fetchImpl: opts.fetchImpl ?? fetch };

  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'no-referrer');
    if (!reply.getHeader('content-security-policy') && !String(reply.getHeader('content-type') ?? '').includes('svg')) {
      reply.header('content-security-policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'");
    }
  });

  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: 'Validation failed', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
    app.log.error(err);
    return reply.code(500).send({ error: 'Internal server error' });
  });

  app.get('/api/v1/health', async () => ({ ok: true, time: new Date().toISOString() }));
  registerAuth(app, db);
  registerDashboard(app, ctx);
  registerAlerts(app, ctx);
  registerAssets(app, ctx);
  registerSearch(app, ctx);
  registerSources(app, ctx);
  registerActors(app, ctx);
  registerExposures(app, ctx);
  registerResponse(app, ctx);
  registerSettings(app, ctx);
  registerReports(app, ctx);
  registerIngest(app, ctx);

  app.get('/api/v1/stream', (req, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    reply.raw.write('retry: 5000\n\n');
    const onEvent = (ev: unknown) => reply.raw.write(`data: ${JSON.stringify(ev)}\n\n`);
    bus.on('event', onEvent);
    const ping = setInterval(() => reply.raw.write(': ping\n\n'), 20_000);
    req.raw.on('close', () => {
      clearInterval(ping);
      bus.off('event', onEvent);
    });
  });

  const dist = config.webDist;
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    await app.register(fastifyStatic, { root: dist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
      return reply.type('text/html').send(fs.readFileSync(path.join(dist, 'index.html')));
    });
  }
  return app;
}
