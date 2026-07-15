import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

// A single shared connection is reused across hot reloads in dev.
declare global {
  // eslint-disable-next-line no-var
  var __copilotDb: Database.Database | undefined;
}

function resolveDbPath(): string {
  const configured = process.env.DATABASE_PATH?.trim();
  if (configured) return path.resolve(configured);
  return path.resolve(process.cwd(), "data", "copilot.db");
}

function createConnection(): Database.Database {
  const dbPath = resolveDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  return db;
}

function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS kv (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      headline    TEXT NOT NULL DEFAULT '',
      company     TEXT NOT NULL DEFAULT '',
      location    TEXT NOT NULL DEFAULT '',
      profile_url TEXT NOT NULL DEFAULT '',
      status      TEXT NOT NULL DEFAULT 'new',
      tags        TEXT NOT NULL DEFAULT '[]',
      source      TEXT NOT NULL DEFAULT '',
      notes       TEXT NOT NULL DEFAULT '',
      score       REAL NOT NULL DEFAULT 0,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL,
      last_action_at TEXT
    );

    CREATE TABLE IF NOT EXISTS candidates (
      id          TEXT PRIMARY KEY,
      kind        TEXT NOT NULL,
      name        TEXT NOT NULL DEFAULT '',
      headline    TEXT NOT NULL DEFAULT '',
      company     TEXT NOT NULL DEFAULT '',
      location    TEXT NOT NULL DEFAULT '',
      url         TEXT NOT NULL DEFAULT '',
      text        TEXT NOT NULL DEFAULT '',
      source      TEXT NOT NULL DEFAULT '',
      imported_at TEXT NOT NULL,
      consumed    INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS action_items (
      id           TEXT PRIMARY KEY,
      week_of      TEXT NOT NULL,
      kind         TEXT NOT NULL,
      contact_id   TEXT,
      target_name  TEXT NOT NULL DEFAULT '',
      target_headline TEXT NOT NULL DEFAULT '',
      target_company  TEXT NOT NULL DEFAULT '',
      target_location TEXT NOT NULL DEFAULT '',
      source_url   TEXT NOT NULL DEFAULT '',
      context      TEXT NOT NULL DEFAULT '',
      draft        TEXT NOT NULL DEFAULT '',
      score        REAL NOT NULL DEFAULT 0,
      matched_audiences TEXT NOT NULL DEFAULT '[]',
      status       TEXT NOT NULL DEFAULT 'pending',
      created_at   TEXT NOT NULL,
      decided_at   TEXT,
      acted_at     TEXT,
      FOREIGN KEY (contact_id) REFERENCES contacts(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_items_week ON action_items(week_of);
    CREATE INDEX IF NOT EXISTS idx_items_status ON action_items(status);
    CREATE INDEX IF NOT EXISTS idx_candidates_consumed ON candidates(consumed);
    CREATE INDEX IF NOT EXISTS idx_contacts_status ON contacts(status);
  `);
}

export function getDb(): Database.Database {
  if (!globalThis.__copilotDb) {
    globalThis.__copilotDb = createConnection();
  }
  return globalThis.__copilotDb;
}
