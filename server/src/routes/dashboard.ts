import type { FastifyInstance } from 'fastify';
import type { Ctx } from './util.js';

export function registerDashboard(app: FastifyInstance, { db }: Ctx) {
  const all = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).all(...p) as T[];
  const one = <T = any>(sql: string, ...p: unknown[]) => db.prepare(sql).get(...p) as T;

  app.get<{ Querystring: { days?: string } }>('/api/v1/dashboard', async (req) => {
    const days = Math.min(Math.max(Number(req.query.days ?? 30) || 30, 7), 180);
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const day = new Date(Date.now() - 86_400_000).toISOString();

    const openAlerts = one("SELECT COUNT(*) c FROM alerts WHERE status IN ('new','in_review','escalated')").c;
    const criticalOpen = one("SELECT COUNT(*) c FROM alerts WHERE status IN ('new','in_review','escalated') AND severity IN ('critical','high')").c;
    const newToday = one('SELECT COUNT(*) c FROM alerts WHERE created_at >= ?', day).c;
    const unassigned = one("SELECT COUNT(*) c FROM alerts WHERE status = 'new' AND assignee_id IS NULL").c;
    const mttt = one(`SELECT AVG((julianday(e.at) - julianday(a.created_at)) * 24) h FROM alerts a JOIN alert_events e ON e.alert_id = a.id AND e.type = 'status_change'
      AND e.id = (SELECT MIN(id) FROM alert_events WHERE alert_id = a.id AND type = 'status_change') WHERE a.created_at >= ?`, since).h;

    const timelineRows = all<{ d: string; severity: string; n: number }>(
      "SELECT substr(created_at,1,10) d, severity, COUNT(*) n FROM alerts WHERE created_at >= ? GROUP BY d, severity ORDER BY d", since);
    const byDay = new Map<string, Record<string, number>>();
    for (let i = days - 1; i >= 0; i--) byDay.set(new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10), { critical: 0, high: 0, medium: 0, low: 0, info: 0 });
    for (const r of timelineRows) if (byDay.has(r.d)) byDay.get(r.d)![r.severity] = r.n;
    const timeline = [...byDay].map(([date, v]) => ({ date, ...v }));

    const byCategory = all('SELECT category name, COUNT(*) value FROM alerts WHERE created_at >= ? GROUP BY category ORDER BY value DESC', since);
    const byStatus = all('SELECT status name, COUNT(*) value FROM alerts GROUP BY status');
    const bySeverityOpen = all("SELECT severity name, COUNT(*) value FROM alerts WHERE status IN ('new','in_review','escalated') GROUP BY severity");
    const topSources = all(`SELECT s.id, s.name, s.type, COUNT(*) value FROM alerts a JOIN sources s ON s.id = a.source_id WHERE a.created_at >= ? GROUP BY s.id ORDER BY value DESC LIMIT 7`, since);
    const topAssets = all(`SELECT s.id, s.value AS asset_value, s.type, COUNT(*) AS value FROM alerts a JOIN assets s ON s.id = a.asset_id WHERE a.created_at >= ? GROUP BY s.id ORDER BY value DESC LIMIT 6`, since);
    const latestAlerts = all(`SELECT a.id, a.number, a.title, a.severity, a.category, a.status, a.score, a.created_at, s.name source_name FROM alerts a LEFT JOIN sources s ON s.id = a.source_id
      ORDER BY a.created_at DESC LIMIT 8`);
    const recentRansomware = all(`SELECT group_name, victim, domain, country, sector, discovered_at,
      EXISTS(SELECT 1 FROM alerts a WHERE a.item_id = ransomware_victims.item_id) AS matched FROM ransomware_victims ORDER BY discovered_at DESC LIMIT 7`);
    const orgCreds = one(`SELECT COUNT(*) c FROM alerts WHERE category IN ('stealer_log','credential_leak','vip_exposure') AND created_at >= ?`, since).c;

    const counters = {
      telegramChannels: one("SELECT COUNT(*) c FROM sources WHERE type = 'telegram'").c,
      discordServers: one("SELECT COUNT(*) c FROM sources WHERE type = 'discord'").c,
      darkWebForums: one("SELECT COUNT(*) c FROM sources WHERE type IN ('forum','marketplace','stealer_market','irc','paste')").c,
      dataPoints: one('SELECT COUNT(*) c FROM items').c,
      credentials: one('SELECT COUNT(*) c FROM credentials').c,
      stealerLogs: one("SELECT COUNT(*) c FROM items WHERE kind = 'stealer_log'").c,
      threatActors: one('SELECT COUNT(*) c FROM threat_actors').c,
      iocs: one('SELECT COUNT(*) c FROM indicators').c,
    };
    const sources = { total: one('SELECT COUNT(*) c FROM sources').c, enabled: one('SELECT COUNT(*) c FROM sources WHERE enabled = 1').c, failing: one("SELECT COUNT(*) c FROM sources WHERE enabled = 1 AND last_status = 'error'").c };
    const ransomware30 = one('SELECT COUNT(*) c FROM ransomware_victims WHERE discovered_at >= ?', since).c;
    const pendingRequests = one("SELECT COUNT(*) c FROM response_requests WHERE status IN ('draft','submitted','in_progress')").c;

    return {
      days,
      kpis: { openAlerts, criticalOpen, newToday, unassigned, mttt, orgCreds, ransomware30, pendingRequests },
      counters, sources, timeline, byCategory, byStatus, bySeverityOpen, topSources, topAssets, latestAlerts, recentRansomware,
    };
  });
}
