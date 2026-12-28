import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export type Db = Database.Database;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'analyst',
  password_hash TEXT NOT NULL, created_at TEXT NOT NULL, last_login_at TEXT, disabled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, role TEXT NOT NULL DEFAULT 'analyst',
  created_by TEXT, created_at TEXT NOT NULL, last_used_at TEXT, revoked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT
);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, connector TEXT NOT NULL, url TEXT, onion INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1, config TEXT NOT NULL DEFAULT '{}', interval_minutes INTEGER NOT NULL DEFAULT 60,
  description TEXT, language TEXT, reliability INTEGER NOT NULL DEFAULT 50, synthetic INTEGER NOT NULL DEFAULT 0,
  last_run_at TEXT, last_status TEXT, last_error TEXT, item_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS collector_runs (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT, status TEXT NOT NULL,
  fetched INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL DEFAULT 0, alerts INTEGER NOT NULL DEFAULT 0, error TEXT
);
CREATE INDEX IF NOT EXISTS idx_runs_source ON collector_runs(source_id, started_at DESC);

CREATE TABLE IF NOT EXISTS threat_actors (
  id TEXT PRIMARY KEY, handle TEXT UNIQUE NOT NULL, aliases TEXT NOT NULL DEFAULT '[]', kind TEXT NOT NULL DEFAULT 'unknown',
  country TEXT, languages TEXT NOT NULL DEFAULT '[]', first_seen TEXT, last_seen TEXT, risk INTEGER NOT NULL DEFAULT 30,
  reputation INTEGER NOT NULL DEFAULT 30, description TEXT, ttps TEXT NOT NULL DEFAULT '[]', sectors TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]', synthetic INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL, external_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '', author TEXT, actor_id TEXT, url TEXT, published_at TEXT NOT NULL, collected_at TEXT NOT NULL,
  metadata TEXT NOT NULL DEFAULT '{}', content_hash TEXT NOT NULL, language TEXT, synthetic INTEGER NOT NULL DEFAULT 0,
  UNIQUE(source_id, external_id)
);
CREATE INDEX IF NOT EXISTS idx_items_pub ON items(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_kind ON items(kind, published_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_actor ON items(actor_id);
CREATE INDEX IF NOT EXISTS idx_items_source ON items(source_id);
CREATE VIRTUAL TABLE IF NOT EXISTS items_fts USING fts5(title, content, author, indicators);

CREATE TABLE IF NOT EXISTS indicators (
  id INTEGER PRIMARY KEY AUTOINCREMENT, item_id TEXT NOT NULL, type TEXT NOT NULL, value TEXT NOT NULL, UNIQUE(item_id, type, value)
);
CREATE INDEX IF NOT EXISTS idx_ind_value ON indicators(type, value);
CREATE INDEX IF NOT EXISTS idx_ind_item ON indicators(item_id);

CREATE TABLE IF NOT EXISTS credentials (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL, source_id TEXT NOT NULL, email TEXT, username TEXT, domain TEXT, url TEXT,
  password_enc TEXT, has_cookies INTEGER NOT NULL DEFAULT 0, cookie_count INTEGER NOT NULL DEFAULT 0, stealer_family TEXT,
  machine_ip TEXT, country TEXT, os TEXT, captured_at TEXT NOT NULL, identity_status TEXT NOT NULL DEFAULT 'unchecked'
);
CREATE INDEX IF NOT EXISTS idx_cred_item ON credentials(item_id);
CREATE INDEX IF NOT EXISTS idx_cred_domain ON credentials(domain);
CREATE INDEX IF NOT EXISTS idx_cred_email ON credentials(email);

CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL, source_id TEXT NOT NULL, bin TEXT NOT NULL, last4 TEXT NOT NULL, brand TEXT,
  card_type TEXT, issuer TEXT, country TEXT, expiry TEXT, has_cvv INTEGER NOT NULL DEFAULT 0, price REAL, captured_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cards_bin ON cards(bin);

CREATE TABLE IF NOT EXISTS ransomware_victims (
  id TEXT PRIMARY KEY, item_id TEXT, source_id TEXT NOT NULL, group_name TEXT NOT NULL, victim TEXT NOT NULL, domain TEXT,
  country TEXT, sector TEXT, discovered_at TEXT NOT NULL, attack_date TEXT, description TEXT, data_size TEXT, claim_url TEXT,
  reference_url TEXT, synthetic INTEGER NOT NULL DEFAULT 0, UNIQUE(group_name, victim)
);
CREATE INDEX IF NOT EXISTS idx_rv_disc ON ransomware_victims(discovered_at DESC);
CREATE INDEX IF NOT EXISTS idx_rv_group ON ransomware_victims(group_name);
CREATE TABLE IF NOT EXISTS ransomware_groups (
  name TEXT PRIMARY KEY, description TEXT, model TEXT, status TEXT NOT NULL DEFAULT 'active', first_seen TEXT, ttps TEXT NOT NULL DEFAULT '[]',
  tools TEXT NOT NULL DEFAULT '[]', synthetic INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, value TEXT NOT NULL, label TEXT, enabled INTEGER NOT NULL DEFAULT 1,
  severity_boost INTEGER NOT NULL DEFAULT 0, config TEXT NOT NULL DEFAULT '{}', notes TEXT, created_by TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(type, value)
);

CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY, number INTEGER UNIQUE NOT NULL, asset_id TEXT NOT NULL, item_id TEXT NOT NULL, category TEXT NOT NULL,
  severity TEXT NOT NULL, score INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'new', assignee_id TEXT, title TEXT NOT NULL,
  summary TEXT, matched TEXT NOT NULL DEFAULT '[]', score_breakdown TEXT NOT NULL DEFAULT '[]', actor_id TEXT, source_id TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, resolved_at TEXT, UNIQUE(asset_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_created ON alerts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_item ON alerts(item_id);
CREATE TABLE IF NOT EXISTS alert_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, alert_id TEXT NOT NULL, type TEXT NOT NULL, actor TEXT NOT NULL, body TEXT, meta TEXT, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ae_alert ON alert_events(alert_id, at);

CREATE TABLE IF NOT EXISTS response_requests (
  id TEXT PRIMARY KEY, number INTEGER UNIQUE NOT NULL, kind TEXT NOT NULL, alert_id TEXT, title TEXT NOT NULL, target_url TEXT,
  target_host TEXT, provider TEXT, reason TEXT, status TEXT NOT NULL DEFAULT 'draft', priority TEXT NOT NULL DEFAULT 'medium',
  notes TEXT, notice TEXT, assignee_id TEXT, created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS request_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, request_id TEXT NOT NULL, type TEXT NOT NULL, actor TEXT NOT NULL, body TEXT, at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, name TEXT NOT NULL, config TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1,
  min_severity TEXT NOT NULL DEFAULT 'high', categories TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS deliveries (
  id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, kind TEXT NOT NULL, ref_id TEXT, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TEXT, response TEXT, error TEXT, created_at TEXT NOT NULL, delivered_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_del_status ON deliveries(status, next_attempt_at);
CREATE TABLE IF NOT EXISTS demo_sink (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, headers TEXT, body TEXT);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL, params TEXT NOT NULL DEFAULT '{}', content TEXT NOT NULL,
  created_by TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS report_schedules (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, frequency TEXT NOT NULL, period_days INTEGER NOT NULL DEFAULT 7, channel_ids TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1, last_run_at TEXT, created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS identity_users (
  id TEXT PRIMARY KEY, upn TEXT UNIQUE NOT NULL, display_name TEXT NOT NULL, department TEXT, job_title TEXT,
  account_enabled INTEGER NOT NULL DEFAULT 1, risk_level TEXT NOT NULL DEFAULT 'none', mfa_enrolled INTEGER NOT NULL DEFAULT 1,
  active_sessions INTEGER NOT NULL DEFAULT 1, last_sign_in TEXT, password_reset_required INTEGER NOT NULL DEFAULT 0
);
`;

export function openDb(file: string): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = OFF');
  db.exec(SCHEMA);
  return db;
}

export function getSetting<T>(db: Db, key: string, fallback: T): T {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setSetting(db: Db, key: string, value: unknown) {
  db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    JSON.stringify(value),
  );
}

export function audit(db: Db, actor: string, action: string, target?: string, detail?: unknown) {
  db.prepare('INSERT INTO audit_log(at, actor, action, target, detail) VALUES(?,?,?,?,?)').run(
    new Date().toISOString(),
    actor,
    action,
    target ?? null,
    detail === undefined ? null : JSON.stringify(detail),
  );
}

export function nextNumber(db: Db, table: 'alerts' | 'response_requests'): number {
  const row = db.prepare(`SELECT COALESCE(MAX(number), 1000) + 1 AS n FROM ${table}`).get() as { n: number };
  return row.n;
}

export const DEFAULT_SETTINGS = {
  credential_display: 'masked' as 'masked' | 'clear',
  retention_days: 365,
  organization: 'Northwind Financial',
  auto_notify: true,
  min_alert_score: 20,
};
