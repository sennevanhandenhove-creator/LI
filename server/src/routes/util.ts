import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db.js';
import { getSetting, DEFAULT_SETTINGS } from '../db.js';
import { decrypt, maskPassword, parseJson } from '../util.js';
import type { AuthUser } from '../types.js';

export interface Ctx {
  db: Db;
  fetchImpl: typeof fetch;
}

export function paging(q: Record<string, any>, defSize = 25) {
  const pageSize = Math.min(Math.max(Number(q.pageSize ?? defSize) || defSize, 1), 200);
  const page = Math.max(Number(q.page ?? 1) || 1, 1);
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function credentialDisplay(db: Db, user?: AuthUser): 'masked' | 'clear' {
  const policy = getSetting(db, 'credential_display', DEFAULT_SETTINGS.credential_display);
  return policy === 'clear' && user && user.role !== 'viewer' ? 'clear' : 'masked';
}

export function serializeCredential(row: any, mode: 'masked' | 'clear') {
  const plain = row.password_enc ? decrypt(row.password_enc) : '';
  const { password_enc, ...rest } = row;
  return {
    ...rest,
    has_cookies: !!row.has_cookies,
    has_password: !!row.password_enc,
    password: mode === 'clear' ? plain : maskPassword(plain),
    password_length: plain.length,
  };
}

export function safeParse<T>(s: string | null, f: T): T {
  return parseJson(s, f);
}

export function like(s: string) {
  return `%${s.replace(/[%_\\]/g, '\\$&')}%`;
}

export function sendCsv(reply: FastifyReply, name: string, csv: string) {
  reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${name}"`);
  return reply.send(csv);
}

export function actorName(req: FastifyRequest): string {
  return req.user?.email ?? 'system';
}
