import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import crypto from 'node:crypto';
import type { Db } from './db.js';
import { audit } from './db.js';
import { config } from './config.js';
import type { AuthUser } from './types.js';
import { hashPassword, id, nowIso, sha256, verifyPassword } from './util.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

const RANK = { viewer: 0, analyst: 1, admin: 2 } as const;
export const COOKIE = 'umbra_session';

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function ensureAdmin(db: Db) {
  const count = (db.prepare('SELECT COUNT(*) c FROM users').get() as { c: number }).c;
  if (count > 0) return;
  const insert = db.prepare('INSERT INTO users(id, email, name, role, password_hash, created_at) VALUES(?,?,?,?,?,?)');
  insert.run(id('usr_'), config.adminEmail, 'Administrator', 'admin', hashPassword(config.adminPassword), nowIso());
}

export function authenticate(db: Db, req: FastifyRequest): AuthUser | null {
  const apiKey = (req.headers['x-api-key'] as string | undefined) ?? (req.headers.authorization?.startsWith('Bearer umb_') ? req.headers.authorization.slice(7) : undefined);
  if (apiKey) {
    const row = db.prepare('SELECT * FROM api_keys WHERE key_hash = ? AND revoked = 0').get(sha256(apiKey)) as any;
    if (!row) return null;
    db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(nowIso(), row.id);
    return { id: row.id, email: `apikey:${row.name}`, name: row.name, role: row.role, via: 'api_key' };
  }
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (!token) return null;
  const s = db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0').get(sha256(token), nowIso()) as any;
  return s ? { id: s.id, email: s.email, name: s.name, role: s.role, via: 'session' } : null;
}

export function requireRole(min: keyof typeof RANK) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!req.user) return reply.code(401).send({ error: 'Authentication required' });
    if (RANK[req.user.role] < RANK[min]) return reply.code(403).send({ error: `Requires ${min} role` });
  };
}

const failures = new Map<string, { n: number; first: number }>();

export function registerAuth(app: FastifyInstance, db: Db) {
  const PUBLIC = new Set(['/api/v1/auth/login', '/api/v1/health', '/api/v1/auth/config']);
  app.addHook('preHandler', async (req, reply) => {
    const path = req.url.split('?')[0];
    if (!path.startsWith('/api/')) return;
    req.user = authenticate(db, req) ?? undefined;
    if (PUBLIC.has(path) || path === '/api/v1/demo/sink') return;
    if (!req.user) return reply.code(401).send({ error: 'Authentication required' });
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.user.role === 'viewer' && path !== '/api/v1/auth/logout') return reply.code(403).send({ error: 'Read-only role' });
  });

  app.get('/api/v1/auth/config', async () => ({ demo: config.demoSeed, adminEmail: config.demoSeed ? config.adminEmail : undefined, demoPasswordHint: config.demoSeed && config.adminPassword === 'umbra-admin' ? 'umbra-admin' : undefined }));

  app.post<{ Body: { email?: string; password?: string } }>('/api/v1/auth/login', async (req, reply) => {
    const { email = '', password = '' } = req.body ?? {};
    const key = `${req.ip}|${email.toLowerCase()}`;
    const f = failures.get(key);
    if (f && Date.now() - f.first < 15 * 60_000 && f.n >= 8) return reply.code(429).send({ error: 'Too many attempts, try again later' });
    const u = db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE AND disabled = 0').get(email) as any;
    if (!u || !verifyPassword(password, u.password_hash)) {
      const cur = f && Date.now() - f.first < 15 * 60_000 ? f : { n: 0, first: Date.now() };
      cur.n++;
      failures.set(key, cur);
      audit(db, email || 'anonymous', 'login_failed', undefined, { ip: req.ip });
      return reply.code(401).send({ error: 'Invalid email or password' });
    }
    failures.delete(key);
    const token = crypto.randomBytes(32).toString('base64url');
    const expires = new Date(Date.now() + config.sessionTtlHours * 3_600_000).toISOString();
    db.prepare('INSERT INTO sessions(token_hash, user_id, created_at, expires_at) VALUES(?,?,?,?)').run(sha256(token), u.id, nowIso(), expires);
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIso(), u.id);
    audit(db, u.email, 'login');
    reply.header('set-cookie', `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${config.sessionTtlHours * 3600}${config.secureCookies ? '; Secure' : ''}`);
    return { user: { id: u.id, email: u.email, name: u.name, role: u.role } };
  });

  app.post('/api/v1/auth/logout', async (req, reply) => {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
    reply.header('set-cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    return { ok: true };
  });

  app.get('/api/v1/auth/me', async (req) => ({ user: req.user }));
}
