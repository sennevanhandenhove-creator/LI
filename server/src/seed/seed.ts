import type { Db } from '../db.js';
import { DEFAULT_SETTINGS, setSetting } from '../db.js';
import { config } from '../config.js';
import { ingestItem, loadAssets } from '../pipeline.js';
import { seedIdentityUser } from '../identity.js';
import { generateReport, saveReport } from '../reports.js';
import type { SourceRow } from '../types.js';
import { hashPassword, id, mulberry32, nowIso } from '../util.js';
import { generateItem, generateOfKind } from './generator.js';
import { DEMO_ACTORS, DEMO_ASSETS, DEMO_SOURCES, LIVE_SOURCES, ORG, RANSOM_GROUPS } from './world.js';
import { nextNumber } from '../db.js';

export interface SeedOptions {
  days?: number;
  seed?: number;
  liveConnectors?: boolean;
  port?: number;
  quiet?: boolean;
}

export function seedDemo(db: Db, opts: SeedOptions = {}) {
  const days = opts.days ?? 90;
  const rng = mulberry32(opts.seed ?? 1337);
  const pick = <T>(a: T[]) => a[Math.floor(rng() * a.length)];
  const log = (m: string) => !opts.quiet && console.log(`[seed] ${m}`);
  const now = new Date();

  for (const [k, v] of Object.entries({ ...DEFAULT_SETTINGS, organization: ORG.name })) setSetting(db, k, v);

  const addUser = (email: string, name: string, role: string, pw: string) => {
    if (!db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) db.prepare('INSERT INTO users(id, email, name, role, password_hash, created_at) VALUES(?,?,?,?,?,?)').run(id('usr_'), email, name, role, hashPassword(pw), nowIso());
  };
  addUser('sara.whitfield@umbra.local', 'Sara Whitfield', 'analyst', 'umbra-analyst');
  addUser('jonas.weber@umbra.local', 'Jonas Weber', 'analyst', 'umbra-analyst');
  addUser('viewer@umbra.local', 'Read-only Viewer', 'viewer', 'umbra-viewer');
  const users = db.prepare("SELECT id, email FROM users WHERE role != 'viewer'").all() as { id: string; email: string }[];

  const insSource = db.prepare(`INSERT INTO sources(id, name, type, connector, url, onion, enabled, config, interval_minutes, description, language, reliability, synthetic, last_run_at, last_status, created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const s of DEMO_SOURCES) {
    insSource.run(`src_${s.slug}`, s.name, s.type, 'demo', s.url ?? null, s.onion ? 1 : 0, 1, JSON.stringify({ itemsPerRun: 2, targetRate: 0.3 }), s.interval ?? 10 + Math.floor(rng() * 20), s.description, s.language ?? 'en', s.reliability, 1,
      new Date(now.getTime() - Math.floor(rng() * 8) * 60_000).toISOString(), 'ok', nowIso());
  }
  for (const s of LIVE_SOURCES) {
    const enabled = opts.liveConnectors && (s.connector === 'ransomware_live' || s.connector === 'hibp');
    insSource.run(`src_${s.slug}`, s.name, s.type, s.connector, null, 0, enabled ? 1 : 0, JSON.stringify(s.config), s.interval, s.description, 'en', 80, 0, null, null, nowIso());
  }
  log(`${DEMO_SOURCES.length + LIVE_SOURCES.length} sources`);

  const insActor = db.prepare(`INSERT INTO threat_actors(id, handle, aliases, kind, country, languages, risk, reputation, description, ttps, sectors, tags, synthetic) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1)`);
  for (const a of DEMO_ACTORS) insActor.run(id('act_'), a.handle, JSON.stringify(a.aliases ?? []), a.kind, a.country, JSON.stringify(a.languages), a.risk, a.rep, a.desc, JSON.stringify(a.ttps), JSON.stringify(a.sectors), JSON.stringify(a.tags));

  const insGroup = db.prepare('INSERT OR IGNORE INTO ransomware_groups(name, description, model, status, ttps, tools, synthetic) VALUES(?,?,?,?,?,?,1)');
  for (const g of RANSOM_GROUPS) insGroup.run(g, `Ransomware operation tracked from leak-site postings. Profile generated for demonstration.`, 'RaaS', 'active', JSON.stringify(['T1486 Data Encrypted for Impact', 'T1490 Inhibit System Recovery', 'T1567 Exfiltration Over Web Service']), JSON.stringify([]));

  const now0 = nowIso();
  for (const a of DEMO_ASSETS) {
    db.prepare('INSERT INTO assets(id, type, value, label, enabled, severity_boost, config, notes, created_by, created_at, updated_at) VALUES(?,?,?,?,1,?,?,?,?,?,?)').run(
      id('ast_'), a.type, a.value, a.label ?? null, a.boost ?? 0, JSON.stringify(a.config ?? {}), a.notes ?? null, 'seed', now0, now0);
  }
  log(`${DEMO_ASSETS.length} watchlist assets`);

  for (const v of ORG.vips) seedIdentityUser(db, { upn: v.email, displayName: v.name, department: v.department, jobTitle: v.title, risk: 'none', sessions: 2 });
  ORG.employees.forEach((e, i) => seedIdentityUser(db, { upn: e.email, displayName: e.name, department: e.department, jobTitle: 'Specialist', risk: i % 5 === 0 ? 'low' : 'none', sessions: 1 + (i % 3) }));

  const sources = db.prepare("SELECT * FROM sources WHERE synthetic = 1").all() as SourceRow[];
  const bySrcType = (t: string) => sources.filter((s) => s.type === t);
  const actorPool = DEMO_ACTORS.filter((a) => a.kind !== 'hacktivist').flatMap((a) => Array(Math.ceil(a.rep / 25)).fill(a.handle));
  const baseSources = sources.filter((s) => !['ransomware_leak', 'news', 'breach_db'].includes(s.type));

  type Planned = { ts: Date; src: SourceRow; kind?: string; targeted?: boolean; actor?: string };
  const planned: Planned[] = [];
  for (let d = days; d >= 0; d--) {
    const dayStart = new Date(now.getTime() - d * 86_400_000);
    const n = 22 + Math.floor(rng() * 14);
    for (let i = 0; i < n; i++) {
      const ts = new Date(dayStart.getTime() - Math.floor(rng() * 86_400_000));
      if (ts > now) continue;
      planned.push({ ts, src: pick(baseSources) });
    }
    const rw = 2 + Math.floor(rng() * 5);
    for (let i = 0; i < rw; i++) planned.push({ ts: new Date(dayStart.getTime() - Math.floor(rng() * 86_400_000)), src: bySrcType('ransomware_leak')[0] });
    if (rng() < 0.7) planned.push({ ts: new Date(dayStart.getTime() - Math.floor(rng() * 86_400_000)), src: bySrcType('news')[0] });
  }
  const story = (hoursAgo: number, kind: string, slug: string, actor?: string) => {
    const src = sources.find((s) => s.id === `src_${slug}`)!;
    planned.push({ ts: new Date(now.getTime() - hoursAgo * 3_600_000), src, kind, targeted: true, actor });
  };
  story(5, 'access_sale', 'accessmart', 'v0idbroker');
  story(9, 'stealer_log', 'logcloud', 'LogHarvest');
  story(22, 'card_dump', 'ccvault', 'cardmancer');
  story(31, 'forum_post', 'darkledger', 'gh0stwriter');
  story(52, 'data_leak', 'lazarusboard', 'ShadowLedger');
  story(75, 'ransomware_post', 'ransom-leaks');
  story(120, 'stealer_log', 'russianmkt', 'LogHarvest');
  story(160, 'chatter', 'tg-fraud', 'ph4ntom_dev');
  story(200, 'source_code', 'nullpoint', 'vantablack');
  story(260, 'credential_leak', 'tg-combo', 'Zeroday_Zed');
  story(310, 'pii_leak', 'tg-sell', 'datamerchant');
  story(380, 'access_sale', 'exploitvault', 'ironcurtain');
  story(500, 'stealer_log', 'botmine', 'orbitfalls');
  story(700, 'card_dump', 'tg-cvv', 'epsilon_ops');
  planned.sort((a, b) => a.ts.getTime() - b.ts.getTime());

  const assets = loadAssets(db);
  let seq = 1;
  let created = 0;
  for (const p of planned) {
    const raw = p.kind
      ? generateOfKind(p.kind as any, rng, p.src, p.ts, seq++, true, p.actor)
      : generateItem(rng, p.src, p.ts, seq++, 0.07, actorPool);
    const res = ingestItem(db, p.src, raw, { notify: false, now: p.ts, assets });
    if (res.created) created++;
  }
  log(`${created} items ingested through the matching pipeline`);

  const alerts = db.prepare('SELECT id, item_id, created_at, severity FROM alerts ORDER BY created_at').all() as { id: string; item_id: string; created_at: string; severity: string }[];
  const ev = db.prepare('INSERT INTO alert_events(alert_id, type, actor, body, meta, at) VALUES(?,?,?,?,?,?)');
  const COMMENTS = [
    'Confirmed the listing is genuine; sample data matches our schema.', 'Credentials rotated and sessions revoked for affected users.', 'Checked with the application owner, this is test data from a past breach.',
    'Escalated to IR; opening a takedown request with the hosting provider.', 'Monitoring seller for follow-up posts.', 'Duplicate of an earlier campaign; linking for context.',
  ];
  for (const a of alerts) {
    const ageH = (now.getTime() - Date.parse(a.created_at)) / 3_600_000;
    let status = 'new';
    const r = rng();
    if (ageH > 72) status = r < 0.55 ? 'resolved' : r < 0.72 ? 'false_positive' : r < 0.84 ? 'in_review' : r < 0.94 ? 'escalated' : 'new';
    else if (ageH > 24) status = r < 0.3 ? 'resolved' : r < 0.5 ? 'in_review' : r < 0.6 ? 'escalated' : r < 0.65 ? 'false_positive' : 'new';
    else if (ageH > 6) status = r < 0.25 ? 'in_review' : 'new';
    if (a.severity === 'critical' && ageH > 3 && status === 'new') status = 'escalated';
    if (status === 'new') continue;
    const u = pick(users);
    const t1 = new Date(Date.parse(a.created_at) + (10 + Math.floor(rng() * 300)) * 60_000);
    const first = status === 'false_positive' || status === 'resolved' ? 'in_review' : status;
    ev.run(a.id, 'status_change', u.email, null, JSON.stringify({ from: 'new', to: first }), t1.toISOString());
    db.prepare('UPDATE alerts SET assignee_id = ?, status = ?, updated_at = ? WHERE id = ?').run(u.id, first, t1.toISOString(), a.id);
    if (rng() < 0.45) ev.run(a.id, 'comment', u.email, pick(COMMENTS), null, new Date(t1.getTime() + 600_000).toISOString());
    if (first !== status) {
      const t2 = new Date(t1.getTime() + (1 + Math.floor(rng() * 48)) * 3_600_000);
      ev.run(a.id, 'status_change', u.email, status === 'false_positive' ? 'Not related to our environment.' : 'Remediated.', JSON.stringify({ from: first, to: status }), t2.toISOString());
      db.prepare('UPDATE alerts SET status = ?, resolved_at = ?, updated_at = ? WHERE id = ?').run(status, t2.toISOString(), t2.toISOString(), a.id);
    }
  }

  const crit = db.prepare("SELECT a.id, a.title, a.created_at, i.url FROM alerts a JOIN items i ON i.id = a.item_id WHERE a.severity IN ('critical','high') AND a.category IN ('access_sale','data_leak','stealer_log','card_fraud','ransomware') ORDER BY a.created_at DESC LIMIT 14").all() as any[];
  const kinds = ['takedown', 'reacquire_logs', 'actor_engagement', 'takedown', 'takedown', 'reacquire_logs'];
  const statuses = ['in_progress', 'submitted', 'draft', 'completed', 'in_progress', 'completed'];
  const insReq = db.prepare(`INSERT INTO response_requests(id, number, kind, alert_id, title, target_url, target_host, provider, reason, status, priority, notice, created_by, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insRev = db.prepare('INSERT INTO request_events(request_id, type, actor, body, at) VALUES(?,?,?,?,?)');
  const providers = ['Bulletproof host (abuse@host.example)', 'Cloudflare abuse desk', 'Telegram abuse', 'Registrar abuse contact'];
  crit.slice(0, 6).forEach((a, idx) => {
    const kind = kinds[idx];
    const rid = id('req_');
    const created = new Date(Date.parse(a.created_at) + 3_600_000 * 2).toISOString();
    let host: string | null = null;
    try { host = a.url ? new URL(a.url).hostname : null; } catch { host = null; }
    insReq.run(rid, nextNumber(db, 'response_requests'), kind, a.id, a.title, a.url, host, pick(providers), 'Seeded example request.', statuses[idx], idx % 2 ? 'high' : 'critical',
      `Subject: Abuse report - request for removal of content (${host ?? 'unknown host'})\n\nHello abuse team,\n\nWe represent ${ORG.name}. The content at ${a.url ?? 'N/A'} exposes our confidential data.\nPlease remove it and confirm.\n\nRegards,\n${ORG.name} Security Team`, 'sara.whitfield@umbra.local', created, created);
    insRev.run(rid, 'created', 'sara.whitfield@umbra.local', 'Request drafted', created);
    if (statuses[idx] !== 'draft') insRev.run(rid, 'status_change', 'sara.whitfield@umbra.local', `draft -> ${statuses[idx] === 'completed' ? 'submitted' : statuses[idx]}`, new Date(Date.parse(created) + 1_800_000).toISOString());
    if (statuses[idx] === 'completed') insRev.run(rid, 'status_change', 'sara.whitfield@umbra.local', 'in_progress -> completed: content removed by provider', new Date(Date.parse(created) + 26 * 3_600_000).toISOString());
  });

  const insCh = db.prepare('INSERT INTO channels(id, type, name, config, enabled, min_severity, categories, created_at) VALUES(?,?,?,?,?,?,?,?)');
  const sinkId = id('chn_');
  insCh.run(sinkId, 'webhook', 'Local webhook sink (demo)', JSON.stringify({ url: `http://127.0.0.1:${opts.port ?? config.port}/api/v1/demo/sink`, secret: 'demo-signing-secret' }), 1, 'high', '[]', nowIso());
  const mailId = id('chn_');
  insCh.run(mailId, 'email', 'SOC mailbox (captured locally)', JSON.stringify({ to: 'soc@northwindfinancial.example', from: 'umbra@northwindfinancial.example' }), 1, 'critical', '[]', nowIso());
  insCh.run(id('chn_'), 'slack', '#soc-alerts (Slack)', JSON.stringify({ webhookUrl: 'https://hooks.slack.com/services/T000/B000/replace-me' }), 0, 'high', '[]', nowIso());
  insCh.run(id('chn_'), 'splunk_hec', 'Splunk SIEM', JSON.stringify({ url: 'https://splunk.example:8088/services/collector/event', token: 'replace-me', sourcetype: 'umbra:alert' }), 0, 'medium', '[]', nowIso());
  insCh.run(id('chn_'), 'syslog', 'QRadar syslog (CEF)', JSON.stringify({ host: '127.0.0.1', port: 514, protocol: 'udp' }), 0, 'medium', '[]', nowIso());
  const topAlerts = db.prepare("SELECT id, title, severity, category, created_at, score, number FROM alerts WHERE severity IN ('critical','high') ORDER BY created_at DESC LIMIT 30").all() as any[];
  for (const a of topAlerts) {
    for (const ch of [sinkId, ...(a.severity === 'critical' ? [mailId] : [])]) {
      db.prepare("INSERT INTO deliveries(id, channel_id, kind, ref_id, payload, status, attempts, response, created_at, delivered_at) VALUES(?,?,?,?,?,'delivered',1,?,?,?)").run(
        id('dlv_'), ch, 'alert', a.id, JSON.stringify({ kind: 'alert', title: `DWM-${a.number}: ${a.title}`, severity: a.severity, category: a.category, at: a.created_at, text: a.title }), ch === sinkId ? 'HTTP 200 {"ok":true}' : 'SMTP not configured: message captured locally', a.created_at, a.created_at);
    }
  }

  const content = generateReport(db, 'executive', { days: 30 });
  saveReport(db, 'executive', content, { days: 30 }, 'seed');
  saveReport(db, 'credentials', generateReport(db, 'credentials', { days: 30 }), { days: 30 }, 'seed');
  db.prepare('INSERT INTO report_schedules(id, type, frequency, period_days, channel_ids, created_at) VALUES(?,?,?,?,?,?)').run(id('sch_'), 'executive', 'weekly', 7, JSON.stringify([mailId]), nowIso());

  const insRun = db.prepare('INSERT INTO collector_runs(id, source_id, started_at, finished_at, status, fetched, created, alerts) VALUES(?,?,?,?,?,?,?,?)');
  for (const s of sources) {
    for (let k = 1; k <= 4; k++) {
      const t = new Date(now.getTime() - k * 30 * 60_000 - Math.floor(rng() * 600_000));
      const c = Math.floor(rng() * 3);
      insRun.run(id('run_'), s.id, t.toISOString(), new Date(t.getTime() + 1500).toISOString(), 'ok', c, c, 0);
    }
  }
  setSetting(db, 'seeded', true);
  const counts = db.prepare('SELECT (SELECT COUNT(*) FROM items) items, (SELECT COUNT(*) FROM alerts) alerts, (SELECT COUNT(*) FROM credentials) creds, (SELECT COUNT(*) FROM ransomware_victims) victims').get();
  log(`done: ${JSON.stringify(counts)}`);
  return counts;
}
