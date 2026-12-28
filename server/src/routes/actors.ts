import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { parseJson } from '../util.js';
import { like, paging, type Ctx } from './util.js';

export function registerActors(app: FastifyInstance, { db }: Ctx) {
  const all = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).all(...p) as T[];
  const one = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).get(...p) as T;
  const mapActor = (a: any) => ({ ...a, aliases: parseJson(a.aliases, []), languages: parseJson(a.languages, []), ttps: parseJson(a.ttps, []), sectors: parseJson(a.sectors, []), tags: parseJson(a.tags, []), synthetic: !!a.synthetic });

  app.get<{ Querystring: Record<string, string> }>('/api/v1/actors', async (req) => {
    const where: string[] = [];
    const p: unknown[] = [];
    if (req.query.q) {
      where.push("(ta.handle LIKE ? ESCAPE '\\' OR ta.aliases LIKE ? ESCAPE '\\' OR ta.description LIKE ? ESCAPE '\\')");
      p.push(like(req.query.q), like(req.query.q), like(req.query.q));
    }
    if (req.query.kind) {
      where.push('ta.kind = ?');
      p.push(req.query.kind);
    }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const { page, pageSize, offset } = paging(req.query, 30);
    const order = req.query.sort === 'recent' ? 'ta.last_seen DESC' : req.query.sort === 'activity' ? 'posts DESC' : 'ta.risk DESC, ta.reputation DESC';
    const total = one(`SELECT COUNT(*) c FROM threat_actors ta ${w}`, ...p).c;
    const rows = all(`SELECT ta.*, (SELECT COUNT(*) FROM items i WHERE i.actor_id = ta.id) posts, (SELECT COUNT(*) FROM alerts a WHERE a.actor_id = ta.id) alerts
      FROM threat_actors ta ${w} ORDER BY ${order} LIMIT ? OFFSET ?`, ...p, pageSize, offset);
    const kinds = all('SELECT kind name, COUNT(*) value FROM threat_actors GROUP BY kind ORDER BY value DESC');
    return { total, page, pageSize, items: rows.map(mapActor), kinds };
  });

  app.get<{ Params: { id: string } }>('/api/v1/actors/:id', async (req, reply) => {
    const a = one('SELECT * FROM threat_actors WHERE id = ? OR handle = ? COLLATE NOCASE', req.params.id, req.params.id);
    if (!a) return reply.code(404).send({ error: 'Actor not found' });
    const recent = all(`SELECT i.id, i.kind, i.title, i.published_at, s.name source_name, s.type source_type, (SELECT COUNT(*) FROM alerts x WHERE x.item_id = i.id) alert_count
      FROM items i JOIN sources s ON s.id = i.source_id WHERE i.actor_id = ? ORDER BY i.published_at DESC LIMIT 15`, a.id);
    const alerts = all('SELECT id, number, title, severity, status, created_at FROM alerts WHERE actor_id = ? ORDER BY created_at DESC LIMIT 10', a.id);
    const sources = all('SELECT s.id, s.name, s.type, COUNT(*) n FROM items i JOIN sources s ON s.id = i.source_id WHERE i.actor_id = ? GROUP BY s.id ORDER BY n DESC LIMIT 8', a.id);
    const kinds = all('SELECT kind name, COUNT(*) value FROM items WHERE actor_id = ? GROUP BY kind ORDER BY value DESC', a.id);
    const weekly = all("SELECT strftime('%Y-%W', published_at) wk, MIN(substr(published_at,1,10)) date, COUNT(*) posts FROM items WHERE actor_id = ? GROUP BY wk ORDER BY wk DESC LIMIT 14", a.id).reverse();
    const stats = one('SELECT COUNT(*) posts FROM items WHERE actor_id = ?', a.id);
    return { actor: mapActor(a), recent, alerts, sources, kinds, weekly, stats };
  });

  app.patch<{ Params: { id: string } }>('/api/v1/actors/:id', { preHandler: requireRole('analyst') }, async (req, reply) => {
    const body = z.object({ description: z.string().max(4000).optional(), risk: z.number().int().min(0).max(100).optional(), reputation: z.number().int().min(0).max(100).optional(), tags: z.array(z.string().max(40)).max(20).optional(), aliases: z.array(z.string().max(60)).max(20).optional() }).parse(req.body);
    const a = one('SELECT * FROM threat_actors WHERE id = ?', req.params.id);
    if (!a) return reply.code(404).send({ error: 'Actor not found' });
    db.prepare('UPDATE threat_actors SET description=?, risk=?, reputation=?, tags=?, aliases=? WHERE id=?').run(
      body.description ?? a.description, body.risk ?? a.risk, body.reputation ?? a.reputation, body.tags ? JSON.stringify(body.tags) : a.tags, body.aliases ? JSON.stringify(body.aliases) : a.aliases, a.id,
    );
    return { actor: mapActor(one('SELECT * FROM threat_actors WHERE id = ?', a.id)) };
  });

  app.get<{ Querystring: { days?: string } }>('/api/v1/ransomware/overview', async (req) => {
    const days = Math.min(Math.max(Number(req.query.days ?? 90) || 90, 7), 365);
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const total = one('SELECT COUNT(*) c FROM ransomware_victims WHERE discovered_at >= ?', since).c;
    const prevSince = new Date(Date.now() - 2 * days * 86_400_000).toISOString();
    const prev = one('SELECT COUNT(*) c FROM ransomware_victims WHERE discovered_at >= ? AND discovered_at < ?', prevSince, since).c;
    const groups = all(`SELECT rv.group_name name, COUNT(*) victims, MAX(rv.discovered_at) last_seen, MIN(rv.discovered_at) first_seen, g.description, g.status
      FROM ransomware_victims rv LEFT JOIN ransomware_groups g ON g.name = rv.group_name WHERE rv.discovered_at >= ? GROUP BY rv.group_name ORDER BY victims DESC`, since);
    const sectors = all("SELECT COALESCE(sector,'Unknown') name, COUNT(*) value FROM ransomware_victims WHERE discovered_at >= ? GROUP BY sector ORDER BY value DESC LIMIT 12", since);
    const countries = all("SELECT COALESCE(country,'??') name, COUNT(*) value FROM ransomware_victims WHERE discovered_at >= ? GROUP BY country ORDER BY value DESC LIMIT 12", since);
    const rows = all("SELECT substr(discovered_at,1,10) d, COUNT(*) n FROM ransomware_victims WHERE discovered_at >= ? GROUP BY d", since);
    const map = new Map(rows.map((r) => [r.d, r.n]));
    const timeline: { date: string; victims: number }[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10);
      timeline.push({ date: d, victims: map.get(d) ?? 0 });
    }
    const matches = one("SELECT COUNT(*) c FROM alerts WHERE category = 'ransomware'").c;
    return { days, total, prev, groups, sectors, countries, timeline, matches, activeGroups: groups.length };
  });

  app.get<{ Querystring: Record<string, string> }>('/api/v1/ransomware/victims', async (req) => {
    const where: string[] = [];
    const p: unknown[] = [];
    for (const [k, col] of [['group', 'rv.group_name'], ['sector', 'rv.sector'], ['country', 'rv.country']] as const) {
      if (req.query[k]) {
        where.push(`${col} = ?`);
        p.push(req.query[k]);
      }
    }
    if (req.query.q) {
      where.push("(rv.victim LIKE ? ESCAPE '\\' OR rv.domain LIKE ? ESCAPE '\\')");
      p.push(like(req.query.q), like(req.query.q));
    }
    if (req.query.matched === 'true') where.push('EXISTS (SELECT 1 FROM alerts a WHERE a.item_id = rv.item_id)');
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const { page, pageSize, offset } = paging(req.query, 25);
    const total = one(`SELECT COUNT(*) c FROM ransomware_victims rv ${w}`, ...p).c;
    const items = all(`SELECT rv.*, (SELECT a.id FROM alerts a WHERE a.item_id = rv.item_id LIMIT 1) alert_id FROM ransomware_victims rv ${w} ORDER BY rv.discovered_at DESC LIMIT ? OFFSET ?`, ...p, pageSize, offset);
    const filtersAvail = { groups: all('SELECT DISTINCT group_name v FROM ransomware_victims ORDER BY v').map((r) => r.v), sectors: all('SELECT DISTINCT sector v FROM ransomware_victims WHERE sector IS NOT NULL ORDER BY v').map((r) => r.v), countries: all('SELECT DISTINCT country v FROM ransomware_victims WHERE country IS NOT NULL ORDER BY v').map((r) => r.v) };
    return { total, page, pageSize, items: items.map((r) => ({ ...r, synthetic: !!r.synthetic })), filters: filtersAvail };
  });

  app.get<{ Params: { name: string } }>('/api/v1/ransomware/groups/:name', async (req, reply) => {
    const g = one('SELECT * FROM ransomware_groups WHERE name = ?', req.params.name);
    if (!g) return reply.code(404).send({ error: 'Group not found' });
    const stats = one('SELECT COUNT(*) victims, MAX(discovered_at) last_seen, MIN(discovered_at) first_seen FROM ransomware_victims WHERE group_name = ?', g.name);
    const sectors = all("SELECT COALESCE(sector,'Unknown') name, COUNT(*) value FROM ransomware_victims WHERE group_name = ? GROUP BY sector ORDER BY value DESC LIMIT 6", g.name);
    const recent = all('SELECT victim, domain, country, sector, discovered_at FROM ransomware_victims WHERE group_name = ? ORDER BY discovered_at DESC LIMIT 10', g.name);
    return { group: { ...g, ttps: parseJson(g.ttps, []), tools: parseJson(g.tools, []) }, stats, sectors, recent };
  });
}
