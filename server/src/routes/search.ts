import type { FastifyInstance } from 'fastify';
import { audit } from '../db.js';
import { ssnToken, normalizeDomain } from '../indicators.js';
import { csvEscape } from '../reports.js';
import { escapeRegex, parseJson } from '../util.js';
import { actorName, paging, sendCsv, type Ctx } from './util.js';

const INDICATOR_OPS: Record<string, string> = { domain: 'domain', email: 'email', ip: 'ip', hash: 'hash', md5: 'md5', sha1: 'sha1', sha256: 'sha256', iban: 'iban', ssn: 'ssn', bin: 'bin', url: 'url', btc: 'btc', swift: 'swift', onion: 'onion' };

export interface ParsedQuery {
  fts: string | null;
  indicators: { type: string; value: string; subdomains?: boolean }[];
  kinds: string[];
  actor: string | null;
  source: string | null;
  free: string[];
}

export function parseQuery(raw: string): ParsedQuery {
  const tokens: string[] = [];
  const re = /(-?[a-z]+:)?("([^"]*)"|\S+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) tokens.push(m[0]);
  const out: ParsedQuery = { fts: null, indicators: [], kinds: [], actor: null, source: null, free: [] };
  const ftsParts: string[] = [];
  for (const t of tokens) {
    const op = /^([a-z]+):(.+)$/i.exec(t);
    if (op && (INDICATOR_OPS[op[1].toLowerCase()] || ['kind', 'actor', 'source'].includes(op[1].toLowerCase()))) {
      const key = op[1].toLowerCase();
      const val = op[2].replace(/^"|"$/g, '');
      if (key === 'kind') out.kinds.push(val);
      else if (key === 'actor') out.actor = val;
      else if (key === 'source') out.source = val;
      else if (key === 'hash') {
        const v = val.toLowerCase();
        out.indicators.push({ type: v.length === 32 ? 'md5' : v.length === 40 ? 'sha1' : 'sha256', value: v });
      } else if (key === 'domain') out.indicators.push({ type: 'domain', value: normalizeDomain(val), subdomains: true });
      else if (key === 'email') out.indicators.push({ type: 'email', value: val.toLowerCase() });
      else if (key === 'iban') out.indicators.push({ type: 'iban', value: val.replace(/\s+/g, '').toUpperCase() });
      else if (key === 'ssn') out.indicators.push({ type: 'ssn', value: ssnToken(val) });
      else if (key === 'bin') out.indicators.push({ type: 'bin', value: val.replace(/\D/g, '').slice(0, 6) });
      else if (key === 'swift') out.indicators.push({ type: 'swift', value: val.toUpperCase() });
      else out.indicators.push({ type: INDICATOR_OPS[key], value: val.toLowerCase() });
      continue;
    }
    out.free.push(t);
    const neg = t.startsWith('-');
    const bare = (neg ? t.slice(1) : t).replace(/^"|"$/g, '');
    const words = bare.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (!words.length) continue;
    const phrase = `"${words.join(' ')}"`;
    const isQuoted = t.replace(/^-/, '').startsWith('"');
    const term = isQuoted || words.length > 1 ? phrase : `"${words[0]}"${words[0].length >= 3 ? '*' : ''}`;
    if (/^or$/i.test(bare)) ftsParts.push('OR');
    else ftsParts.push(neg ? `NOT ${term}` : term);
  }
  // FTS5 does not allow leading NOT; drop negations that lead
  while (ftsParts[0] === 'NOT' || ftsParts[0]?.startsWith('NOT ')) ftsParts.shift();
  out.fts = ftsParts.length ? ftsParts.join(' ').replace(/ OR NOT /g, ' OR ') : null;
  return out;
}

export function sanitizeSnippet(s: string): string {
  return s
    .replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
    .replace(/\u0001/g, '<mark>')
    .replace(/\u0002/g, '</mark>');
}

export function registerSearch(app: FastifyInstance, { db }: Ctx) {
  function build(q: Record<string, string>) {
    const parsed = parseQuery(q.q ?? '');
    const where: string[] = [];
    const p: unknown[] = [];
    let from = 'items i';
    if (parsed.fts) {
      from = 'items_fts JOIN items i ON i.rowid = items_fts.rowid';
      where.push('items_fts MATCH ?');
      p.push(parsed.fts);
    }
    for (const ind of parsed.indicators) {
      if (ind.subdomains) {
        where.push("EXISTS (SELECT 1 FROM indicators n WHERE n.item_id = i.id AND n.type = 'domain' AND (n.value = ? OR n.value LIKE ? ESCAPE '\\'))");
        p.push(ind.value, '%.' + ind.value.replace(/[%_\\]/g, '\\$&'));
      } else {
        where.push('EXISTS (SELECT 1 FROM indicators n WHERE n.item_id = i.id AND n.type = ? AND n.value = ?)');
        p.push(ind.type, ind.value);
      }
    }
    const kinds = [...parsed.kinds, ...(q.kind ?? '').split(',').filter(Boolean)];
    if (kinds.length) {
      where.push(`i.kind IN (${kinds.map(() => '?').join(',')})`);
      p.push(...kinds);
    }
    const actor = parsed.actor ?? q.actor;
    if (actor) {
      where.push('i.author LIKE ? COLLATE NOCASE');
      p.push(actor);
    }
    const src = parsed.source ?? q.source;
    if (src) {
      where.push('i.source_id IN (SELECT id FROM sources WHERE name LIKE ? OR id = ?)');
      p.push(`%${src}%`, src);
    }
    if (q.source_type) {
      where.push(`i.source_id IN (SELECT id FROM sources WHERE type IN (${q.source_type.split(',').map(() => '?').join(',')}))`);
      p.push(...q.source_type.split(','));
    }
    if (q.source_id) {
      where.push('i.source_id = ?');
      p.push(q.source_id);
    }
    if (q.actor_id) {
      where.push('i.actor_id = ?');
      p.push(q.actor_id);
    }
    if (q.from) {
      where.push('i.published_at >= ?');
      p.push(q.from);
    }
    if (q.to) {
      where.push('i.published_at <= ?');
      p.push(q.to);
    }
    return { parsed, from, where: where.length ? 'WHERE ' + where.join(' AND ') : '', p };
  }

  app.get<{ Querystring: Record<string, string> }>('/api/v1/search', async (req) => {
    const { parsed, from, where, p } = build(req.query);
    const { page, pageSize, offset } = paging(req.query, 20);
    const sort = req.query.sort === 'date' || !parsed.fts ? 'i.published_at DESC' : 'rank';
    const snippetCol = parsed.fts ? "snippet(items_fts, 1, char(1), char(2), ' … ', 28)" : "substr(i.content, 1, 240)";
    const total = (db.prepare(`SELECT COUNT(*) c FROM ${from} ${where}`).get(...p) as { c: number }).c;
    const rows = db.prepare(`SELECT i.id, i.kind, i.title, i.author, i.actor_id, i.url, i.published_at, i.synthetic, i.metadata, s.id source_id, s.name source_name, s.type source_type, s.onion source_onion,
        ${snippetCol} AS snip, (SELECT COUNT(*) FROM alerts a WHERE a.item_id = i.id) AS alert_count
      FROM ${from} JOIN sources s ON s.id = i.source_id ${where} ORDER BY ${sort} LIMIT ? OFFSET ?`).all(...p, pageSize, offset) as any[];
    const facetKinds = db.prepare(`SELECT i.kind name, COUNT(*) value FROM ${from} ${where} GROUP BY i.kind ORDER BY value DESC`).all(...p);
    const facetSources = db.prepare(`SELECT s.type name, COUNT(*) value FROM ${from} JOIN sources s ON s.id = i.source_id ${where} GROUP BY s.type ORDER BY value DESC`).all(...p);
    return {
      total, page, pageSize, parsed: { indicators: parsed.indicators.map((i) => ({ type: i.type })), fts: parsed.fts },
      items: rows.map((r) => ({ ...r, snippet: sanitizeSnippet(r.snip ?? ''), snip: undefined, metadata: parseJson(r.metadata, {}) })),
      facets: { kinds: facetKinds, sourceTypes: facetSources },
    };
  });

  app.get<{ Querystring: Record<string, string> }>('/api/v1/search/export', async (req, reply) => {
    const { parsed, from, where, p } = build(req.query);
    const rows = db.prepare(`SELECT i.id, i.kind, i.title, i.author, i.url, i.published_at, s.name source_name, s.type source_type FROM ${from} JOIN sources s ON s.id = i.source_id ${where}
      ORDER BY i.published_at DESC LIMIT 10000`).all(...p) as any[];
    audit(db, actorName(req), 'export_search', undefined, { q: req.query.q, count: rows.length });
    if (req.query.format === 'json') return reply.header('content-disposition', 'attachment; filename="umbra-search.json"').send({ query: req.query.q, count: rows.length, results: rows });
    void parsed;
    const csv = ['id,published_at,kind,source,source_type,author,title,url'].concat(rows.map((r) => [r.id, r.published_at, r.kind, r.source_name, r.source_type, r.author, r.title, r.url].map(csvEscape).join(',')));
    return sendCsv(reply, 'umbra-search.csv', csv.join('\n'));
  });

  app.get<{ Params: { id: string } }>('/api/v1/items/:id', async (req, reply) => {
    const i = db.prepare('SELECT i.*, s.name source_name, s.type source_type, s.onion source_onion FROM items i JOIN sources s ON s.id = i.source_id WHERE i.id = ?').get(req.params.id) as any;
    if (!i) return reply.code(404).send({ error: 'Item not found' });
    return {
      item: { ...i, metadata: parseJson(i.metadata, {}) },
      indicators: db.prepare('SELECT type, value FROM indicators WHERE item_id = ?').all(i.id),
      alerts: db.prepare('SELECT a.id, a.number, a.title, a.severity, a.status FROM alerts a WHERE a.item_id = ?').all(i.id),
      cards: db.prepare('SELECT * FROM cards WHERE item_id = ?').all(i.id),
      victim: db.prepare('SELECT * FROM ransomware_victims WHERE item_id = ?').get(i.id),
      credentialCount: (db.prepare('SELECT COUNT(*) c FROM credentials WHERE item_id = ?').get(i.id) as { c: number }).c,
    };
  });

  app.get<{ Params: { id: string } }>('/api/v1/items/:id/snapshot.svg', async (req, reply) => {
    const i = db.prepare('SELECT i.*, s.name source_name, s.type source_type FROM items i JOIN sources s ON s.id = i.source_id WHERE i.id = ?').get(req.params.id) as any;
    if (!i) return reply.code(404).send({ error: 'Item not found' });
    const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
    const wrap = (text: string, width: number, maxLines: number) => {
      const lines: string[] = [];
      for (const para of text.split('\n')) {
        let cur = '';
        for (const w of para.split(/\s+/)) {
          if ((cur + ' ' + w).trim().length > width) {
            lines.push(cur);
            cur = w;
          } else cur = (cur + ' ' + w).trim();
        }
        lines.push(cur);
      }
      return lines.slice(0, maxLines);
    };
    const body = wrap(i.content, 86, 14);
    const title = wrap(i.title, 70, 2);
    const text = body.map((l, n) => `<text x="28" y="${156 + n * 20}" fill="#c9ccd6" font-size="13">${esc(l)}</text>`).join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="${Math.max(260, 190 + body.length * 20)}" font-family="ui-monospace,Menlo,Consolas,monospace">
<rect width="100%" height="100%" rx="10" fill="#0e1015"/><rect width="100%" height="34" rx="10" fill="#1b1e27"/><rect y="20" width="100%" height="14" fill="#1b1e27"/>
<circle cx="18" cy="17" r="5" fill="#ff5f57"/><circle cx="36" cy="17" r="5" fill="#febc2e"/><circle cx="54" cy="17" r="5" fill="#28c840"/>
<text x="76" y="22" fill="#8b8fa3" font-size="12">${esc(i.source_name)} - captured ${esc(i.collected_at.slice(0, 16).replace('T', ' '))} UTC</text>
${title.map((l, n) => `<text x="28" y="${72 + n * 24}" fill="#ffffff" font-size="18" font-weight="bold">${esc(l)}</text>`).join('')}
<text x="28" y="124" fill="#7f8bff" font-size="12">${esc(i.author ?? 'anonymous')}  |  ${esc(i.kind.replace(/_/g, ' '))}  |  ${esc(i.published_at.slice(0, 10))}</text>
<line x1="28" y1="136" x2="732" y2="136" stroke="#2a2e3b"/>${text}
<text x="28" y="${Math.max(260, 190 + body.length * 20) - 14}" fill="#5d6175" font-size="11">Rendered text snapshot of the captured listing${i.synthetic ? ' (synthetic demo data)' : ''}. Sensitive values are redacted.</text></svg>`;
    return reply.type('image/svg+xml').header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'").send(svg);
  });
  void escapeRegex;
}
