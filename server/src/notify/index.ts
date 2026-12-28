import type { Db } from '../db.js';
import { config as appConfig } from '../config.js';
import { id, nowIso, parseJson, severityRank } from '../util.js';
import { send, SECRET_KEYS, type NotificationPayload } from './senders.js';

export { CHANNEL_TYPES, SECRET_KEYS } from './senders.js';

export interface ChannelRow {
  id: string;
  type: string;
  name: string;
  config: string;
  enabled: number;
  min_severity: string;
  categories: string;
  created_at: string;
}

const MAX_ATTEMPTS = 4;

export function maskChannelConfig(cfg: Record<string, any>) {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(cfg)) out[k] = SECRET_KEYS.has(k) && v ? '••••••••' : v;
  return out;
}

export function mergeChannelConfig(prev: Record<string, any>, next: Record<string, any>) {
  const out: Record<string, any> = { ...next };
  for (const k of Object.keys(next)) if (SECRET_KEYS.has(k) && next[k] === '••••••••') out[k] = prev[k];
  return out;
}

export function alertPayload(db: Db, alertId: string): NotificationPayload | null {
  const a = db
    .prepare(
      `SELECT al.*, ast.value AS asset_value, ast.type AS asset_type, s.name AS source_name FROM alerts al
       JOIN assets ast ON ast.id = al.asset_id LEFT JOIN sources s ON s.id = al.source_id WHERE al.id = ?`,
    )
    .get(alertId) as any;
  if (!a) return null;
  const base = appConfig.publicUrl || `http://localhost:${appConfig.port}`;
  return {
    kind: 'alert',
    title: `DWM-${a.number}: ${a.title}`,
    text: a.summary ?? a.title,
    severity: a.severity,
    category: a.category,
    url: `${base}/alerts/${a.id}`,
    at: a.created_at,
    alert: { id: a.id, number: a.number, severity: a.severity, score: a.score, category: a.category, status: a.status, asset: a.asset_value, asset_type: a.asset_type, source: a.source_name },
    fields: [
      { label: 'Severity', value: a.severity },
      { label: 'Category', value: a.category.replace(/_/g, ' ') },
      { label: 'Asset', value: `${a.asset_type}: ${a.asset_value}` },
      { label: 'Source', value: a.source_name ?? 'n/a' },
      { label: 'Score', value: String(a.score) },
    ],
  };
}

export function enqueueAlertNotifications(db: Db, alertId: string): number {
  const payload = alertPayload(db, alertId);
  if (!payload) return 0;
  const channels = db.prepare('SELECT * FROM channels WHERE enabled = 1').all() as ChannelRow[];
  let n = 0;
  for (const ch of channels) {
    if (severityRank(payload.severity ?? 'info') < severityRank(ch.min_severity)) continue;
    const cats = parseJson<string[]>(ch.categories, []);
    if (cats.length && !cats.includes(payload.category ?? '')) continue;
    enqueue(db, ch.id, 'alert', alertId, payload);
    n++;
  }
  if (n) setImmediate(() => void processDeliveries(db));
  return n;
}

export function enqueue(db: Db, channelId: string, kind: string, refId: string | null, payload: NotificationPayload): string {
  const did = id('dlv_');
  db.prepare('INSERT INTO deliveries(id, channel_id, kind, ref_id, payload, status, next_attempt_at, created_at) VALUES(?,?,?,?,?,?,?,?)').run(
    did, channelId, kind, refId, JSON.stringify(payload), 'pending', nowIso(), nowIso(),
  );
  return did;
}

let processing = false;

export async function processDeliveries(db: Db, fetchImpl: typeof fetch = fetch): Promise<number> {
  if (processing) return 0;
  processing = true;
  let done = 0;
  try {
    const due = db.prepare("SELECT * FROM deliveries WHERE status = 'pending' AND next_attempt_at <= ? ORDER BY created_at LIMIT 25").all(nowIso()) as any[];
    for (const d of due) {
      const ch = db.prepare('SELECT * FROM channels WHERE id = ?').get(d.channel_id) as ChannelRow | undefined;
      if (!ch) {
        db.prepare("UPDATE deliveries SET status='failed', error='channel deleted' WHERE id = ?").run(d.id);
        continue;
      }
      const attempts = d.attempts + 1;
      try {
        const response = await send(ch.type, parseJson(ch.config, {}), JSON.parse(d.payload), fetchImpl);
        db.prepare("UPDATE deliveries SET status='delivered', attempts=?, response=?, error=NULL, delivered_at=? WHERE id = ?").run(attempts, response, nowIso(), d.id);
      } catch (e: any) {
        const msg = String(e?.message ?? e).slice(0, 400);
        if (attempts >= MAX_ATTEMPTS) db.prepare("UPDATE deliveries SET status='failed', attempts=?, error=? WHERE id = ?").run(attempts, msg, d.id);
        else {
          const next = new Date(Date.now() + 30_000 * 4 ** (attempts - 1)).toISOString();
          db.prepare('UPDATE deliveries SET attempts=?, error=?, next_attempt_at=? WHERE id = ?').run(attempts, msg, next, d.id);
        }
      }
      done++;
    }
  } finally {
    processing = false;
  }
  return done;
}

export async function sendTest(db: Db, channelId: string, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; response?: string; error?: string }> {
  const ch = db.prepare('SELECT * FROM channels WHERE id = ?').get(channelId) as ChannelRow | undefined;
  if (!ch) return { ok: false, error: 'Channel not found' };
  const payload: NotificationPayload = {
    kind: 'test',
    title: 'Umbra test notification',
    text: 'This is a test message from Umbra Dark Web Monitoring. If you can read this, the integration works.',
    severity: 'info',
    at: nowIso(),
    fields: [{ label: 'Channel', value: ch.name }],
  };
  const did = id('dlv_');
  try {
    const response = await send(ch.type, parseJson(ch.config, {}), payload, fetchImpl);
    db.prepare("INSERT INTO deliveries(id, channel_id, kind, payload, status, attempts, response, created_at, delivered_at) VALUES(?,?,?,?,?,?,?,?,?)").run(did, ch.id, 'test', JSON.stringify(payload), 'delivered', 1, response, nowIso(), nowIso());
    return { ok: true, response };
  } catch (e: any) {
    const error = String(e?.message ?? e).slice(0, 400);
    db.prepare("INSERT INTO deliveries(id, channel_id, kind, payload, status, attempts, error, created_at) VALUES(?,?,?,?,?,?,?,?)").run(did, ch.id, 'test', JSON.stringify(payload), 'failed', 1, error, nowIso());
    return { ok: false, error };
  }
}
