import { openDb, type Db } from '../db.js';
import { ensureAdmin } from '../auth.js';
import { buildApp } from '../app.js';
import { seedDemo } from '../seed/seed.js';
import type { FastifyInstance } from 'fastify';

export async function makeApp(opts: { seed?: boolean; fetchImpl?: typeof fetch } = {}): Promise<{ db: Db; app: FastifyInstance }> {
  const db = openDb(':memory:');
  ensureAdmin(db);
  if (opts.seed) seedDemo(db, { days: 30, quiet: true });
  const app = await buildApp(db, { fetchImpl: opts.fetchImpl });
  return { db, app };
}

export async function login(app: FastifyInstance, email = 'admin@umbra.local', password = 'umbra-admin') {
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });
  const cookie = String(res.headers['set-cookie']).split(';')[0];
  return { res, headers: { cookie } };
}
