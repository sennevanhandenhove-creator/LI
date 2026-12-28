import type { Db } from './db.js';
import { DEFAULT_SETTINGS, getSetting } from './db.js';
import { COLLECTORS } from './collectors/index.js';
import { loadAssets, ingestItem } from './pipeline.js';
import { processDeliveries } from './notify/index.js';
import { publish } from './events.js';
import { id, nowIso, parseJson } from './util.js';
import type { SourceRow } from './types.js';
import { generateReport, saveReport } from './reports.js';
import { enqueue } from './notify/index.js';

const running = new Set<string>();

export interface RunResult {
  runId: string;
  status: 'ok' | 'error' | 'skipped';
  fetched: number;
  created: number;
  alerts: number;
  error?: string;
}

export async function runSource(db: Db, sourceId: string, opts: { fetchImpl?: typeof fetch; now?: () => Date } = {}): Promise<RunResult> {
  const source = db.prepare('SELECT * FROM sources WHERE id = ?').get(sourceId) as SourceRow | undefined;
  if (!source) throw new Error('Source not found');
  if (running.has(sourceId)) return { runId: '', status: 'skipped', fetched: 0, created: 0, alerts: 0, error: 'already running' };
  running.add(sourceId);
  const runId = id('run_');
  const started = nowIso();
  db.prepare("INSERT INTO collector_runs(id, source_id, started_at, status) VALUES(?,?,?,'running')").run(runId, sourceId, started);
  let fetched = 0;
  let created = 0;
  let alerts = 0;
  try {
    const collector = COLLECTORS[source.connector];
    if (!collector) throw new Error(`Unknown connector "${source.connector}"`);
    const config = { ...collector.defaults, ...parseJson<Record<string, unknown>>(source.config, {}) };
    const items = await collector.collect(source, config, { db, fetch: opts.fetchImpl ?? fetch, now: opts.now ?? (() => new Date()) });
    fetched = items.length;
    const assets = loadAssets(db);
    for (const raw of items) {
      try {
        const res = ingestItem(db, source, raw, { assets, notify: true });
        if (res.created) {
          created++;
          alerts += res.alertIds.length;
        }
      } catch (e) {
        console.error(`ingest failed for ${source.name}:`, e);
      }
    }
    db.prepare("UPDATE collector_runs SET finished_at=?, status='ok', fetched=?, created=?, alerts=? WHERE id=?").run(nowIso(), fetched, created, alerts, runId);
    db.prepare("UPDATE sources SET last_run_at=?, last_status='ok', last_error=NULL WHERE id=?").run(nowIso(), sourceId);
    publish({ type: 'collector.run', sourceId, status: 'ok', created });
    return { runId, status: 'ok', fetched, created, alerts };
  } catch (e: any) {
    const error = String(e?.message ?? e).slice(0, 500);
    db.prepare("UPDATE collector_runs SET finished_at=?, status='error', fetched=?, created=?, alerts=?, error=? WHERE id=?").run(nowIso(), fetched, created, alerts, error, runId);
    db.prepare("UPDATE sources SET last_run_at=?, last_status='error', last_error=? WHERE id=?").run(nowIso(), error, sourceId);
    publish({ type: 'collector.run', sourceId, status: 'error', created });
    return { runId, status: 'error', fetched, created, alerts, error };
  } finally {
    running.delete(sourceId);
  }
}

export function dueSources(db: Db, now = new Date()): SourceRow[] {
  const rows = db.prepare("SELECT * FROM sources WHERE enabled = 1 AND connector != 'ingest'").all() as SourceRow[];
  return rows.filter((s) => !s.last_run_at || now.getTime() - Date.parse(s.last_run_at) >= s.interval_minutes * 60_000);
}

export async function runDueReports(db: Db, now = new Date()) {
  const schedules = db.prepare('SELECT * FROM report_schedules WHERE enabled = 1').all() as any[];
  for (const s of schedules) {
    const freqDays = s.frequency === 'daily' ? 1 : s.frequency === 'weekly' ? 7 : 30;
    if (s.last_run_at && now.getTime() - Date.parse(s.last_run_at) < freqDays * 86_400_000) continue;
    const content = generateReport(db, s.type, { days: s.period_days });
    const rid = saveReport(db, s.type, content, { days: s.period_days }, 'scheduler');
    db.prepare('UPDATE report_schedules SET last_run_at = ? WHERE id = ?').run(now.toISOString(), s.id);
    for (const chId of parseJson<string[]>(s.channel_ids, [])) {
      enqueue(db, chId, 'report', rid, {
        kind: 'report', title: content.title, text: content.summary.join(' '), at: now.toISOString(),
        fields: content.kpis.slice(0, 6).map((k) => ({ label: k.label, value: String(k.value) })),
      });
    }
  }
}

export function purgeOld(db: Db) {
  const days = getSetting(db, 'retention_days', DEFAULT_SETTINGS.retention_days);
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  const old = db.prepare('SELECT rowid AS rid, id FROM items WHERE published_at < ? AND id NOT IN (SELECT item_id FROM alerts)').all(cutoff) as { rid: number; id: string }[];
  const tx = db.transaction(() => {
    for (const o of old) {
      db.prepare('DELETE FROM items_fts WHERE rowid = ?').run(o.rid);
      db.prepare('DELETE FROM indicators WHERE item_id = ?').run(o.id);
      db.prepare('DELETE FROM credentials WHERE item_id = ?').run(o.id);
      db.prepare('DELETE FROM cards WHERE item_id = ?').run(o.id);
      db.prepare('DELETE FROM items WHERE id = ?').run(o.id);
    }
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(nowIso());
    db.prepare("DELETE FROM demo_sink WHERE id NOT IN (SELECT id FROM demo_sink ORDER BY id DESC LIMIT 200)").run();
  });
  tx();
  return old.length;
}

export function startScheduler(db: Db): () => void {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      for (const s of dueSources(db)) await runSource(db, s.id);
    } catch (e) {
      console.error('scheduler tick failed', e);
    } finally {
      busy = false;
    }
  };
  const timers = [
    setInterval(tick, 15_000),
    setInterval(() => void processDeliveries(db), 5_000),
    setInterval(() => void runDueReports(db).catch((e) => console.error('reports', e)), 60_000),
    setInterval(() => purgeOld(db), 6 * 3_600_000),
  ];
  setTimeout(tick, 3_000);
  return () => timers.forEach(clearInterval);
}
