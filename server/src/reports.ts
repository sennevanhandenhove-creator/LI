import type { Db } from './db.js';
import { getSetting, DEFAULT_SETTINGS } from './db.js';
import { id, maskEmail, nowIso } from './util.js';

export type ReportType = 'executive' | 'credentials' | 'ransomware' | 'actors';
export const REPORT_TYPES: { type: ReportType; label: string; description: string }[] = [
  { type: 'executive', label: 'Executive summary', description: 'Alert volume, severity mix, triage performance and key exposures for leadership.' },
  { type: 'credentials', label: 'Credential exposure', description: 'Stealer-log and leaked-credential exposure of monitored domains and VIP accounts.' },
  { type: 'ransomware', label: 'Ransomware landscape', description: 'Leak-site activity, targeted sectors and countries, and watchlist matches.' },
  { type: 'actors', label: 'Threat actor activity', description: 'Most active actors, their categories and recent activity touching your assets.' },
];

export type Section =
  | { title: string; kind: 'table'; columns: string[]; rows: (string | number)[][] }
  | { title: string; kind: 'bars'; rows: { label: string; value: number }[] }
  | { title: string; kind: 'text'; text: string };

export interface ReportContent {
  title: string;
  type: ReportType;
  organization: string;
  period: { from: string; to: string; days: number };
  generatedAt: string;
  summary: string[];
  kpis: { label: string; value: string | number; hint?: string }[];
  sections: Section[];
}

const q = <T = any>(db: Db, sql: string, ...p: unknown[]) => db.prepare(sql).all(...p) as T[];
const one = <T = any>(db: Db, sql: string, ...p: unknown[]) => db.prepare(sql).get(...p) as T;
const pretty = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function generateReport(db: Db, type: ReportType, opts: { days?: number } = {}): ReportContent {
  const days = Math.min(Math.max(opts.days ?? 30, 1), 365);
  const to = new Date();
  const from = new Date(to.getTime() - days * 86_400_000).toISOString();
  const prevFrom = new Date(to.getTime() - 2 * days * 86_400_000).toISOString();
  const org = getSetting(db, 'organization', DEFAULT_SETTINGS.organization);
  const base = { organization: org, type, period: { from, to: to.toISOString(), days }, generatedAt: nowIso() };
  switch (type) {
    case 'executive':
      return executive(db, base, from, prevFrom, days);
    case 'credentials':
      return credentials(db, base, from, days);
    case 'ransomware':
      return ransomware(db, base, from, prevFrom, days);
    case 'actors':
      return actors(db, base, from, days);
  }
}

type Base = Pick<ReportContent, 'organization' | 'type' | 'period' | 'generatedAt'>;

function executive(db: Db, base: Base, from: string, prevFrom: string, days: number): ReportContent {
  const cur = one(db, 'SELECT COUNT(*) c FROM alerts WHERE created_at >= ?', from).c as number;
  const prev = one(db, 'SELECT COUNT(*) c FROM alerts WHERE created_at >= ? AND created_at < ?', prevFrom, from).c as number;
  const bySev = q(db, 'SELECT severity label, COUNT(*) value FROM alerts WHERE created_at >= ? GROUP BY severity', from);
  const byCat = q(db, 'SELECT category label, COUNT(*) value FROM alerts WHERE created_at >= ? GROUP BY category ORDER BY value DESC', from);
  const byStatus = q(db, 'SELECT status label, COUNT(*) value FROM alerts WHERE created_at >= ? GROUP BY status', from);
  const crit = one(db, "SELECT COUNT(*) c FROM alerts WHERE created_at >= ? AND severity = 'critical'", from).c as number;
  const open = one(db, "SELECT COUNT(*) c FROM alerts WHERE status IN ('new','in_review','escalated')").c as number;
  const resolved = one(db, "SELECT COUNT(*) c FROM alerts WHERE created_at >= ? AND status IN ('resolved','false_positive')", from).c as number;
  const ttt = one(db, `SELECT AVG((julianday(e.at) - julianday(a.created_at)) * 24) h FROM alerts a JOIN alert_events e ON e.alert_id = a.id AND e.type = 'status_change'
      AND e.id = (SELECT MIN(id) FROM alert_events WHERE alert_id = a.id AND type = 'status_change') WHERE a.created_at >= ?`, from).h as number | null;
  const topAssets = q(db, `SELECT s.value, s.type, COUNT(*) n, MAX(a.score) top FROM alerts a JOIN assets s ON s.id = a.asset_id WHERE a.created_at >= ? GROUP BY s.id ORDER BY n DESC LIMIT 8`, from);
  const topSources = q(db, `SELECT s.name, COUNT(*) n FROM alerts a JOIN sources s ON s.id = a.source_id WHERE a.created_at >= ? GROUP BY s.id ORDER BY n DESC LIMIT 6`, from);
  const critical = q(db, `SELECT number, title, status, created_at FROM alerts WHERE created_at >= ? AND severity = 'critical' ORDER BY created_at DESC LIMIT 10`, from);
  const delta = prev ? Math.round(((cur - prev) / prev) * 100) : null;
  const summary = [
    `${cur} alerts were raised in the last ${days} days${delta === null ? '' : ` (${delta >= 0 ? '+' : ''}${delta}% versus the previous period)`}, of which ${crit} were critical.`,
    `${open} alerts are currently open; ${resolved} alerts from this period were closed (resolved or marked false positive).`,
    byCat[0] ? `The most common exposure category was ${pretty(byCat[0].label)} (${byCat[0].value} alerts).` : 'No alerts were raised in this period.',
  ];
  return {
    ...base, title: `Executive summary - ${base.organization}`, summary,
    kpis: [
      { label: 'Alerts raised', value: cur, hint: delta === null ? undefined : `${delta >= 0 ? '+' : ''}${delta}% vs previous` },
      { label: 'Critical alerts', value: crit },
      { label: 'Open alerts', value: open },
      { label: 'Closed this period', value: resolved },
      { label: 'Avg. time to first triage', value: ttt === null ? 'n/a' : `${ttt.toFixed(1)} h` },
    ],
    sections: [
      { title: 'Alerts by severity', kind: 'bars', rows: bySev.map((r) => ({ label: pretty(r.label), value: r.value })) },
      { title: 'Alerts by category', kind: 'bars', rows: byCat.map((r) => ({ label: pretty(r.label), value: r.value })) },
      { title: 'Alerts by status', kind: 'bars', rows: byStatus.map((r) => ({ label: pretty(r.label), value: r.value })) },
      { title: 'Most targeted assets', kind: 'table', columns: ['Asset', 'Type', 'Alerts', 'Peak score'], rows: topAssets.map((r) => [r.value, pretty(r.type), r.n, r.top]) },
      { title: 'Top sources', kind: 'table', columns: ['Source', 'Alerts'], rows: topSources.map((r) => [r.name, r.n]) },
      { title: 'Critical alerts', kind: 'table', columns: ['Ref', 'Title', 'Status', 'Raised'], rows: critical.map((r) => [`DWM-${r.number}`, r.title, pretty(r.status), r.created_at.slice(0, 10)]) },
    ],
  };
}

function credentials(db: Db, base: Base, from: string, days: number): ReportContent {
  const total = one(db, 'SELECT COUNT(*) c FROM credentials WHERE captured_at >= ?', from).c as number;
  const orgDomains = q<{ value: string }>(db, "SELECT value FROM assets WHERE type = 'domain' AND enabled = 1").map((r) => r.value);
  const where = orgDomains.length ? orgDomains.map(() => "(c.email LIKE ? OR c.domain LIKE ? OR c.domain = ?)").join(' OR ') : '0';
  const params = orgDomains.flatMap((d) => [`%@${d}`, `%${d}`, d]);
  const mine = q(db, `SELECT c.*, i.title FROM credentials c JOIN items i ON i.id = c.item_id WHERE c.captured_at >= ? AND (${where})`, from, ...params);
  const unique = new Set(mine.map((m) => m.email)).size;
  const cookies = mine.filter((m) => m.has_cookies).length;
  const families = new Map<string, number>();
  for (const m of mine) if (m.stealer_family) families.set(m.stealer_family, (families.get(m.stealer_family) ?? 0) + 1);
  const accounts = new Map<string, { n: number; cookies: number; last: string }>();
  for (const m of mine) {
    const k = m.email ?? m.username ?? 'unknown';
    const a = accounts.get(k) ?? { n: 0, cookies: 0, last: '' };
    a.n++;
    if (m.has_cookies) a.cookies++;
    if (m.captured_at > a.last) a.last = m.captured_at;
    accounts.set(k, a);
  }
  const idStatus = new Map<string, number>();
  for (const m of mine) idStatus.set(m.identity_status, (idStatus.get(m.identity_status) ?? 0) + 1);
  const top = [...accounts.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12);
  return {
    ...base, title: `Credential exposure report - ${base.organization}`,
    summary: [
      `${mine.length} credential records tied to monitored domains were observed in the last ${days} days, covering ${unique} unique accounts.`,
      `${cookies} records include live session cookies that can bypass MFA, and should be prioritised for session revocation.`,
      `${total} credential records were indexed overall during the period (all organisations).`,
    ],
    kpis: [
      { label: 'Org credential records', value: mine.length }, { label: 'Unique accounts', value: unique }, { label: 'With session cookies', value: cookies },
      { label: 'Total indexed', value: total },
    ],
    sections: [
      { title: 'Stealer families', kind: 'bars', rows: [...families].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value })) },
      { title: 'Identity remediation status', kind: 'bars', rows: [...idStatus].map(([label, value]) => ({ label: pretty(label), value })) },
      { title: 'Most exposed accounts (masked)', kind: 'table', columns: ['Account', 'Records', 'With cookies', 'Last seen'], rows: top.map(([k, v]) => [maskEmail(k), v.n, v.cookies, v.last.slice(0, 10)]) },
    ],
  };
}

function ransomware(db: Db, base: Base, from: string, prevFrom: string, days: number): ReportContent {
  const cur = one(db, 'SELECT COUNT(*) c FROM ransomware_victims WHERE discovered_at >= ?', from).c as number;
  const prev = one(db, 'SELECT COUNT(*) c FROM ransomware_victims WHERE discovered_at >= ? AND discovered_at < ?', prevFrom, from).c as number;
  const groups = q(db, 'SELECT group_name label, COUNT(*) value FROM ransomware_victims WHERE discovered_at >= ? GROUP BY group_name ORDER BY value DESC LIMIT 10', from);
  const sectors = q(db, "SELECT COALESCE(sector,'Unknown') label, COUNT(*) value FROM ransomware_victims WHERE discovered_at >= ? GROUP BY sector ORDER BY value DESC LIMIT 10", from);
  const countries = q(db, "SELECT COALESCE(country,'??') label, COUNT(*) value FROM ransomware_victims WHERE discovered_at >= ? GROUP BY country ORDER BY value DESC LIMIT 10", from);
  const matches = q(db, `SELECT a.number, a.title, a.severity, a.created_at FROM alerts a WHERE a.category = 'ransomware' AND a.created_at >= ? ORDER BY a.created_at DESC`, from);
  const fin = one(db, "SELECT COUNT(*) c FROM ransomware_victims WHERE discovered_at >= ? AND sector LIKE 'Financ%'", from).c as number;
  const delta = prev ? Math.round(((cur - prev) / prev) * 100) : null;
  return {
    ...base, title: `Ransomware landscape - ${base.organization}`,
    summary: [
      `${cur} victims were posted on monitored leak sites in the last ${days} days${delta === null ? '' : ` (${delta >= 0 ? '+' : ''}${delta}% versus the previous period)`}.`,
      groups[0] ? `${pretty(groups[0].label)} was the most active group with ${groups[0].value} postings.` : 'No postings observed.',
      `${fin} victims were in the financial services sector; ${matches.length} postings matched your watchlist.`,
    ],
    kpis: [{ label: 'Victims posted', value: cur }, { label: 'Financial sector', value: fin }, { label: 'Watchlist matches', value: matches.length }, { label: 'Active groups', value: groups.length }],
    sections: [
      { title: 'Most active groups', kind: 'bars', rows: groups },
      { title: 'Targeted sectors', kind: 'bars', rows: sectors },
      { title: 'Victim countries', kind: 'bars', rows: countries },
      { title: 'Watchlist matches', kind: 'table', columns: ['Ref', 'Title', 'Severity', 'Raised'], rows: matches.map((m) => [`DWM-${m.number}`, m.title, pretty(m.severity), m.created_at.slice(0, 10)]) },
    ],
  };
}

function actors(db: Db, base: Base, from: string, days: number): ReportContent {
  const top = q(db, `SELECT ta.handle, ta.kind, ta.country, ta.risk, COUNT(i.id) n FROM items i JOIN threat_actors ta ON ta.id = i.actor_id WHERE i.published_at >= ? GROUP BY ta.id ORDER BY n DESC LIMIT 12`, from);
  const touching = q(db, `SELECT ta.handle, ta.kind, COUNT(a.id) n, MAX(a.score) top FROM alerts a JOIN threat_actors ta ON ta.id = a.actor_id WHERE a.created_at >= ? GROUP BY ta.id ORDER BY n DESC LIMIT 10`, from);
  const kinds = q(db, `SELECT ta.kind label, COUNT(*) value FROM items i JOIN threat_actors ta ON ta.id = i.actor_id WHERE i.published_at >= ? GROUP BY ta.kind ORDER BY value DESC`, from);
  const newcomers = one(db, 'SELECT COUNT(*) c FROM threat_actors WHERE first_seen >= ?', from).c as number;
  return {
    ...base, title: `Threat actor activity - ${base.organization}`,
    summary: [
      `${top.length} actors were active in the last ${days} days; ${newcomers} were seen for the first time.`,
      touching[0] ? `${touching[0].handle} was linked to the most alerts against your assets (${touching[0].n}).` : 'No actors were linked to alerts against your assets.',
    ],
    kpis: [{ label: 'Active actors', value: top.length }, { label: 'New actors', value: newcomers }, { label: 'Actors tied to alerts', value: touching.length }],
    sections: [
      { title: 'Actor categories', kind: 'bars', rows: kinds.map((k) => ({ label: pretty(k.label), value: k.value })) },
      { title: 'Most active actors', kind: 'table', columns: ['Handle', 'Category', 'Country', 'Risk', 'Posts'], rows: top.map((t) => [t.handle, pretty(t.kind), t.country ?? '-', t.risk, t.n]) },
      { title: 'Actors linked to alerts on your assets', kind: 'table', columns: ['Handle', 'Category', 'Alerts', 'Peak score'], rows: touching.map((t) => [t.handle, pretty(t.kind), t.n, t.top]) },
    ],
  };
}

export function saveReport(db: Db, type: string, content: ReportContent, params: unknown, by: string): string {
  const rid = id('rpt_');
  db.prepare('INSERT INTO reports(id, type, title, params, content, created_by, created_at) VALUES(?,?,?,?,?,?,?)').run(rid, type, content.title, JSON.stringify(params), JSON.stringify(content), by, nowIso());
  return rid;
}

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function reportToHtml(r: ReportContent): string {
  const body = r.sections.map((s) => {
    if (s.kind === 'text') return `<h3>${esc(s.title)}</h3><p>${esc(s.text)}</p>`;
    if (s.kind === 'bars') {
      const max = Math.max(1, ...s.rows.map((x) => x.value));
      return `<h3>${esc(s.title)}</h3>${s.rows.map((x) => `<div class="bar"><span>${esc(x.label)}</span><i style="width:${(x.value / max) * 100}%"></i><b>${x.value}</b></div>`).join('') || '<p class="muted">No data</p>'}`;
    }
    return `<h3>${esc(s.title)}</h3><table><thead><tr>${s.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${s.rows.map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${s.columns.length}" class="muted">No data</td></tr>`}</tbody></table>`;
  }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(r.title)}</title><style>
body{font-family:Inter,system-ui,sans-serif;max-width:880px;margin:32px auto;color:#1c2024;padding:0 20px}h1{margin-bottom:4px}.muted{color:#6b7280}
.kpis{display:flex;gap:12px;flex-wrap:wrap;margin:16px 0}.kpi{border:1px solid #e5e7eb;border-radius:10px;padding:10px 16px;min-width:130px}.kpi b{display:block;font-size:24px}
table{border-collapse:collapse;width:100%;margin-bottom:12px;font-size:14px}th,td{text-align:left;padding:6px 10px;border-bottom:1px solid #e5e7eb}th{background:#f6f7f9}
.bar{display:grid;grid-template-columns:180px 1fr 50px;gap:8px;align-items:center;margin:4px 0;font-size:14px}.bar i{display:block;height:10px;background:#6e56cf;border-radius:5px}.bar b{text-align:right}
</style></head><body><h1>${esc(r.title)}</h1><div class="muted">Period: ${esc(r.period.from.slice(0, 10))} to ${esc(r.period.to.slice(0, 10))} | Generated ${esc(r.generatedAt)}</div>
<ul>${r.summary.map((s) => `<li>${esc(s)}</li>`).join('')}</ul><div class="kpis">${r.kpis.map((k) => `<div class="kpi"><span class="muted">${esc(k.label)}</span><b>${esc(k.value)}</b>${k.hint ? `<small class="muted">${esc(k.hint)}</small>` : ''}</div>`).join('')}</div>${body}</body></html>`;
}

export function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  const safe = typeof v === 'string' && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function reportToCsv(r: ReportContent): string {
  const lines: string[] = [[r.title].map(csvEscape).join(','), ''];
  lines.push('KPI,Value', ...r.kpis.map((k) => [k.label, k.value].map(csvEscape).join(',')), '');
  for (const s of r.sections) {
    lines.push(csvEscape(s.title));
    if (s.kind === 'table') {
      lines.push(s.columns.map(csvEscape).join(','), ...s.rows.map((row) => row.map(csvEscape).join(',')));
    } else if (s.kind === 'bars') {
      lines.push('Label,Value', ...s.rows.map((x) => [x.label, x.value].map(csvEscape).join(',')));
    } else lines.push(csvEscape(s.text));
    lines.push('');
  }
  return lines.join('\n');
}
