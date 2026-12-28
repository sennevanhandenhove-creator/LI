import type { FastifyInstance } from 'fastify';
import { audit } from '../db.js';
import { csvEscape } from '../reports.js';
import { actorName, credentialDisplay, like, paging, sendCsv, serializeCredential, type Ctx } from './util.js';
import { parseJson } from '../util.js';

export function registerExposures(app: FastifyInstance, { db }: Ctx) {
  const all = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).all(...p) as T[];
  const one = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).get(...p) as T;

  function mineClause(alias = 'c') {
    const domains = all<{ value: string }>("SELECT value FROM assets WHERE type = 'domain' AND enabled = 1").map((r) => r.value);
    const vip = all<{ config: string }>("SELECT config FROM assets WHERE type = 'vip' AND enabled = 1").flatMap((r) => parseJson<{ emails?: string[] }>(r.config, {}).emails ?? []);
    const parts: string[] = [];
    const p: unknown[] = [];
    for (const d of domains) {
      parts.push(`${alias}.email LIKE ? OR ${alias}.domain = ? OR ${alias}.domain LIKE ?`);
      p.push(`%@${d}`, d, `%.${d}`);
    }
    for (const e of vip) {
      parts.push(`${alias}.email = ?`);
      p.push(e);
    }
    return { sql: parts.length ? `(${parts.join(' OR ')})` : '0', p };
  }

  app.get('/api/v1/exposures/summary', async () => {
    const m = mineClause();
    return {
      orgCredentials: one(`SELECT COUNT(*) c FROM credentials c WHERE ${m.sql}`, ...m.p).c,
      orgAccounts: one(`SELECT COUNT(DISTINCT c.email) c FROM credentials c WHERE ${m.sql}`, ...m.p).c,
      withCookies: one(`SELECT COUNT(*) c FROM credentials c WHERE c.has_cookies = 1 AND ${m.sql}`, ...m.p).c,
      totalCredentials: one('SELECT COUNT(*) c FROM credentials').c,
      stealerLogs: one("SELECT COUNT(*) c FROM items WHERE kind = 'stealer_log'").c,
      cards: one('SELECT COUNT(*) c FROM cards').c,
      orgCards: one('SELECT COUNT(*) c FROM cards WHERE bin IN (SELECT value FROM assets WHERE type = \'bin\' AND enabled = 1)').c,
      leaks: one("SELECT COUNT(*) c FROM items WHERE kind IN ('data_leak','breach_db','source_code','pii_leak','paste','combolist','credential_leak')").c,
      identity: all('SELECT identity_status name, COUNT(*) value FROM credentials c WHERE ' + m.sql + ' GROUP BY identity_status', ...m.p),
      families: all(`SELECT stealer_family name, COUNT(*) value FROM credentials c WHERE stealer_family IS NOT NULL AND ${m.sql} GROUP BY stealer_family ORDER BY value DESC`, ...m.p),
    };
  });

  function credQuery(q: Record<string, string>) {
    const where: string[] = [];
    const p: unknown[] = [];
    if ((q.scope ?? 'mine') === 'mine') {
      const m = mineClause();
      where.push(m.sql);
      p.push(...m.p);
    }
    if (q.q) {
      where.push("(c.email LIKE ? ESCAPE '\\' OR c.domain LIKE ? ESCAPE '\\' OR c.username LIKE ? ESCAPE '\\')");
      p.push(like(q.q), like(q.q), like(q.q));
    }
    if (q.family) {
      where.push('c.stealer_family = ?');
      p.push(q.family);
    }
    if (q.has_cookies === 'true') where.push('c.has_cookies = 1');
    if (q.identity_status) {
      where.push('c.identity_status = ?');
      p.push(q.identity_status);
    }
    return { w: where.length ? 'WHERE ' + where.join(' AND ') : '', p };
  }

  app.get<{ Querystring: Record<string, string> }>('/api/v1/exposures/credentials', async (req) => {
    const { w, p } = credQuery(req.query);
    const { page, pageSize, offset } = paging(req.query, 25);
    const mode = credentialDisplay(db, req.user);
    const total = one(`SELECT COUNT(*) c FROM credentials c ${w}`, ...p).c;
    const rows = all(`SELECT c.*, i.title item_title, s.name source_name, s.type source_type, (SELECT a.id FROM alerts a WHERE a.item_id = c.item_id LIMIT 1) alert_id
      FROM credentials c JOIN items i ON i.id = c.item_id JOIN sources s ON s.id = c.source_id ${w} ORDER BY c.captured_at DESC LIMIT ? OFFSET ?`, ...p, pageSize, offset);
    return { total, page, pageSize, display: mode, items: rows.map((r) => serializeCredential(r, mode)) };
  });

  app.get<{ Querystring: Record<string, string> }>('/api/v1/exposures/credentials/export.csv', async (req, reply) => {
    const { w, p } = credQuery(req.query);
    const mode = credentialDisplay(db, req.user);
    const rows = all(`SELECT c.*, s.name source_name FROM credentials c JOIN sources s ON s.id = c.source_id ${w} ORDER BY c.captured_at DESC LIMIT 20000`, ...p).map((r) => serializeCredential(r, mode));
    audit(db, actorName(req), 'export_credentials', undefined, { count: rows.length, display: mode });
    const csv = ['captured_at,email,domain,url,password,has_cookies,stealer_family,country,source,identity_status'].concat(
      rows.map((r) => [r.captured_at, r.email, r.domain, r.url, r.password, r.has_cookies, r.stealer_family, r.country, r.source_name, r.identity_status].map(csvEscape).join(',')));
    return sendCsv(reply, 'umbra-credentials.csv', csv.join('\n'));
  });

  app.get<{ Querystring: Record<string, string> }>('/api/v1/exposures/cards', async (req) => {
    const where: string[] = [];
    const p: unknown[] = [];
    if ((req.query.scope ?? 'mine') === 'mine') where.push("c.bin IN (SELECT value FROM assets WHERE type = 'bin' AND enabled = 1)");
    if (req.query.bin) {
      where.push('c.bin LIKE ?');
      p.push(req.query.bin.replace(/\D/g, '') + '%');
    }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const { page, pageSize, offset } = paging(req.query, 25);
    const total = one(`SELECT COUNT(*) c FROM cards c ${w}`, ...p).c;
    const items = all(`SELECT c.*, i.title item_title, s.name source_name, (SELECT a.id FROM alerts a WHERE a.item_id = c.item_id LIMIT 1) alert_id FROM cards c JOIN items i ON i.id = c.item_id JOIN sources s ON s.id = c.source_id
      ${w} ORDER BY c.captured_at DESC LIMIT ? OFFSET ?`, ...p, pageSize, offset);
    const byBin = all(`SELECT c.bin name, COUNT(*) value FROM cards c ${w} GROUP BY c.bin ORDER BY value DESC LIMIT 8`, ...p);
    return { total, page, pageSize, items: items.map((r) => ({ ...r, has_cvv: !!r.has_cvv, pan_masked: `${r.bin}${'*'.repeat(6)}${r.last4}` })), byBin };
  });

  app.get<{ Querystring: Record<string, string> }>('/api/v1/exposures/items', async (req) => {
    const group = req.query.group ?? 'leaks';
    const kinds = group === 'stealer_logs' ? ['stealer_log'] : ['data_leak', 'breach_db', 'source_code', 'pii_leak', 'paste', 'combolist', 'credential_leak'];
    const where = [`i.kind IN (${kinds.map(() => '?').join(',')})`];
    const p: unknown[] = [...kinds];
    if (req.query.kind) {
      where.push('i.kind = ?');
      p.push(req.query.kind);
    }
    if (req.query.q) {
      where.push("(i.title LIKE ? ESCAPE '\\' OR i.content LIKE ? ESCAPE '\\')");
      p.push(like(req.query.q), like(req.query.q));
    }
    if (req.query.matched === 'true') where.push('EXISTS (SELECT 1 FROM alerts a WHERE a.item_id = i.id)');
    const w = 'WHERE ' + where.join(' AND ');
    const { page, pageSize, offset } = paging(req.query, 20);
    const total = one(`SELECT COUNT(*) c FROM items i ${w}`, ...p).c;
    const items = all(`SELECT i.id, i.kind, i.title, i.author, i.published_at, i.metadata, s.name source_name, s.type source_type,
      (SELECT COUNT(*) FROM credentials c WHERE c.item_id = i.id) cred_count, (SELECT COUNT(*) FROM credentials c WHERE c.item_id = i.id AND c.has_cookies = 1) cookie_count,
      (SELECT a.id FROM alerts a WHERE a.item_id = i.id ORDER BY a.score DESC LIMIT 1) alert_id, (SELECT MAX(a.severity) FROM alerts a WHERE a.item_id = i.id) alert_severity
      FROM items i JOIN sources s ON s.id = i.source_id ${w} ORDER BY i.published_at DESC LIMIT ? OFFSET ?`, ...p, pageSize, offset);
    return { total, page, pageSize, items: items.map((r) => ({ ...r, metadata: parseJson(r.metadata, {}) })) };
  });
}
