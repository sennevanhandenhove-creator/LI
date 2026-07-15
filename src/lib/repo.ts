import { getDb } from "./db";
import { DEFAULT_SETTINGS } from "./defaults";
import type {
  ActionItem,
  ActionKind,
  ActionStatus,
  Candidate,
  Contact,
  ContactStatus,
  Settings,
  WeekStats,
} from "./types";

/* ----------------------------------------------------------------------------
 * Settings
 * -------------------------------------------------------------------------- */

const SETTINGS_KEY = "settings";

export function getSettings(): Settings {
  const db = getDb();
  const row = db.prepare("SELECT value FROM kv WHERE key = ?").get(SETTINGS_KEY) as
    | { value: string }
    | undefined;
  if (!row) return DEFAULT_SETTINGS;
  try {
    const parsed = JSON.parse(row.value) as Partial<Settings>;
    // Merge with defaults so newly added fields are always present.
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      profile: { ...DEFAULT_SETTINGS.profile, ...(parsed.profile ?? {}) },
      caps: { ...DEFAULT_SETTINGS.caps, ...(parsed.caps ?? {}) },
      audiences: parsed.audiences ?? DEFAULT_SETTINGS.audiences,
      keywords: parsed.keywords ?? DEFAULT_SETTINGS.keywords,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): Settings {
  const db = getDb();
  db.prepare(
    "INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(SETTINGS_KEY, JSON.stringify(settings));
  return settings;
}

/* ----------------------------------------------------------------------------
 * Contacts (CRM)
 * -------------------------------------------------------------------------- */

interface ContactRow {
  id: string;
  name: string;
  headline: string;
  company: string;
  location: string;
  profile_url: string;
  status: string;
  tags: string;
  source: string;
  notes: string;
  score: number;
  created_at: string;
  updated_at: string;
  last_action_at: string | null;
}

function mapContact(row: ContactRow): Contact {
  return {
    id: row.id,
    name: row.name,
    headline: row.headline,
    company: row.company,
    location: row.location,
    profileUrl: row.profile_url,
    status: row.status as ContactStatus,
    tags: safeJsonArray(row.tags),
    source: row.source,
    notes: row.notes,
    score: row.score,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastActionAt: row.last_action_at,
  };
}

export function listContacts(): Contact[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM contacts ORDER BY score DESC, updated_at DESC")
    .all() as ContactRow[];
  return rows.map(mapContact);
}

export function getContact(id: string): Contact | null {
  const db = getDb();
  const row = db.prepare("SELECT * FROM contacts WHERE id = ?").get(id) as
    | ContactRow
    | undefined;
  return row ? mapContact(row) : null;
}

export function findContactByProfileUrl(url: string): Contact | null {
  if (!url) return null;
  const db = getDb();
  const row = db.prepare("SELECT * FROM contacts WHERE profile_url = ?").get(url) as
    | ContactRow
    | undefined;
  return row ? mapContact(row) : null;
}

export interface UpsertContactInput {
  id?: string;
  name: string;
  headline?: string;
  company?: string;
  location?: string;
  profileUrl?: string;
  status?: ContactStatus;
  tags?: string[];
  source?: string;
  notes?: string;
  score?: number;
}

export function upsertContact(input: UpsertContactInput): Contact {
  const db = getDb();
  const now = new Date().toISOString();

  const existing = input.id
    ? getContact(input.id)
    : input.profileUrl
      ? findContactByProfileUrl(input.profileUrl)
      : null;

  if (existing) {
    const merged: Contact = {
      ...existing,
      name: input.name ?? existing.name,
      headline: input.headline ?? existing.headline,
      company: input.company ?? existing.company,
      location: input.location ?? existing.location,
      profileUrl: input.profileUrl ?? existing.profileUrl,
      status: input.status ?? existing.status,
      tags: input.tags ?? existing.tags,
      source: input.source ?? existing.source,
      notes: input.notes ?? existing.notes,
      score: input.score ?? existing.score,
      updatedAt: now,
    };
    db.prepare(
      `UPDATE contacts SET name=?, headline=?, company=?, location=?, profile_url=?,
        status=?, tags=?, source=?, notes=?, score=?, updated_at=? WHERE id=?`,
    ).run(
      merged.name,
      merged.headline,
      merged.company,
      merged.location,
      merged.profileUrl,
      merged.status,
      JSON.stringify(merged.tags),
      merged.source,
      merged.notes,
      merged.score,
      merged.updatedAt,
      merged.id,
    );
    return merged;
  }

  const id = input.id ?? cryptoId("con");
  const contact: Contact = {
    id,
    name: input.name,
    headline: input.headline ?? "",
    company: input.company ?? "",
    location: input.location ?? "",
    profileUrl: input.profileUrl ?? "",
    status: input.status ?? "new",
    tags: input.tags ?? [],
    source: input.source ?? "",
    notes: input.notes ?? "",
    score: input.score ?? 0,
    createdAt: now,
    updatedAt: now,
    lastActionAt: null,
  };
  db.prepare(
    `INSERT INTO contacts (id, name, headline, company, location, profile_url, status,
      tags, source, notes, score, created_at, updated_at, last_action_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    contact.id,
    contact.name,
    contact.headline,
    contact.company,
    contact.location,
    contact.profileUrl,
    contact.status,
    JSON.stringify(contact.tags),
    contact.source,
    contact.notes,
    contact.score,
    contact.createdAt,
    contact.updatedAt,
    contact.lastActionAt,
  );
  return contact;
}

export function updateContactFields(
  id: string,
  fields: Partial<Pick<Contact, "status" | "notes" | "tags">> & { markActedNow?: boolean },
): Contact | null {
  const existing = getContact(id);
  if (!existing) return null;
  const db = getDb();
  const now = new Date().toISOString();
  const next: Contact = {
    ...existing,
    status: fields.status ?? existing.status,
    notes: fields.notes ?? existing.notes,
    tags: fields.tags ?? existing.tags,
    updatedAt: now,
    lastActionAt: fields.markActedNow ? now : existing.lastActionAt,
  };
  db.prepare(
    "UPDATE contacts SET status=?, notes=?, tags=?, updated_at=?, last_action_at=? WHERE id=?",
  ).run(
    next.status,
    next.notes,
    JSON.stringify(next.tags),
    next.updatedAt,
    next.lastActionAt,
    id,
  );
  return next;
}

export function deleteContact(id: string): void {
  const db = getDb();
  db.prepare("DELETE FROM contacts WHERE id = ?").run(id);
}

/* ----------------------------------------------------------------------------
 * Candidates (raw imported posts / people awaiting queue generation)
 * -------------------------------------------------------------------------- */

interface CandidateRow {
  id: string;
  kind: string;
  name: string;
  headline: string;
  company: string;
  location: string;
  url: string;
  text: string;
  source: string;
  imported_at: string;
  consumed: number;
}

function mapCandidate(row: CandidateRow): Candidate {
  return {
    id: row.id,
    kind: row.kind as Candidate["kind"],
    name: row.name,
    headline: row.headline,
    company: row.company,
    location: row.location,
    url: row.url,
    text: row.text,
    source: row.source,
    importedAt: row.imported_at,
    consumed: row.consumed === 1,
  };
}

export function addCandidates(
  candidates: Omit<Candidate, "id" | "importedAt" | "consumed">[],
): number {
  const db = getDb();
  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO candidates (id, kind, name, headline, company, location, url, text, source, imported_at, consumed)
     VALUES (?,?,?,?,?,?,?,?,?,?,0)`,
  );
  const tx = db.transaction((rows: typeof candidates) => {
    for (const c of rows) {
      insert.run(
        cryptoId("cand"),
        c.kind,
        c.name,
        c.headline,
        c.company,
        c.location,
        c.url,
        c.text,
        c.source,
        now,
      );
    }
  });
  tx(candidates);
  return candidates.length;
}

export function listUnconsumedCandidates(): Candidate[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM candidates WHERE consumed = 0 ORDER BY imported_at ASC")
    .all() as CandidateRow[];
  return rows.map(mapCandidate);
}

export function countUnconsumedCandidates(): number {
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM candidates WHERE consumed = 0")
    .get() as { n: number };
  return row.n;
}

export function markCandidatesConsumed(ids: string[]): void {
  if (ids.length === 0) return;
  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");
  db.prepare(`UPDATE candidates SET consumed = 1 WHERE id IN (${placeholders})`).run(...ids);
}

/* ----------------------------------------------------------------------------
 * Action items (the weekly review queue)
 * -------------------------------------------------------------------------- */

interface ActionItemRow {
  id: string;
  week_of: string;
  kind: string;
  contact_id: string | null;
  target_name: string;
  target_headline: string;
  target_company: string;
  target_location: string;
  source_url: string;
  context: string;
  draft: string;
  score: number;
  matched_audiences: string;
  status: string;
  created_at: string;
  decided_at: string | null;
  acted_at: string | null;
}

function mapActionItem(row: ActionItemRow): ActionItem {
  return {
    id: row.id,
    weekOf: row.week_of,
    kind: row.kind as ActionKind,
    contactId: row.contact_id,
    targetName: row.target_name,
    targetHeadline: row.target_headline,
    targetCompany: row.target_company,
    targetLocation: row.target_location,
    sourceUrl: row.source_url,
    context: row.context,
    draft: row.draft,
    score: row.score,
    matchedAudiences: safeJsonArray(row.matched_audiences),
    status: row.status as ActionStatus,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    actedAt: row.acted_at,
  };
}

export type NewActionItem = Omit<
  ActionItem,
  "id" | "status" | "createdAt" | "decidedAt" | "actedAt"
> & { status?: ActionStatus };

export function addActionItems(items: NewActionItem[]): ActionItem[] {
  const db = getDb();
  const now = new Date().toISOString();
  const insert = db.prepare(
    `INSERT INTO action_items (id, week_of, kind, contact_id, target_name, target_headline,
      target_company, target_location, source_url, context, draft, score, matched_audiences,
      status, created_at, decided_at, acted_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL)`,
  );
  const created: ActionItem[] = [];
  const tx = db.transaction((rows: NewActionItem[]) => {
    for (const it of rows) {
      const id = cryptoId("item");
      insert.run(
        id,
        it.weekOf,
        it.kind,
        it.contactId,
        it.targetName,
        it.targetHeadline,
        it.targetCompany,
        it.targetLocation,
        it.sourceUrl,
        it.context,
        it.draft,
        it.score,
        JSON.stringify(it.matchedAudiences),
        it.status ?? "pending",
        now,
      );
      created.push({
        ...it,
        id,
        status: it.status ?? "pending",
        createdAt: now,
        decidedAt: null,
        actedAt: null,
      });
    }
  });
  tx(items);
  return created;
}

export function listActionItemsForWeek(weekOf: string): ActionItem[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM action_items WHERE week_of = ? ORDER BY score DESC, created_at ASC")
    .all(weekOf) as ActionItemRow[];
  return rows.map(mapActionItem);
}

export function getActionItem(id: string): ActionItem | null {
  const db = getDb();
  const row = db.prepare("SELECT * FROM action_items WHERE id = ?").get(id) as
    | ActionItemRow
    | undefined;
  return row ? mapActionItem(row) : null;
}

export function updateActionItem(
  id: string,
  fields: Partial<Pick<ActionItem, "status" | "draft">>,
): ActionItem | null {
  const existing = getActionItem(id);
  if (!existing) return null;
  const db = getDb();
  const now = new Date().toISOString();

  const status = fields.status ?? existing.status;
  const draft = fields.draft ?? existing.draft;
  const decidedAt =
    fields.status && fields.status !== "pending" ? (existing.decidedAt ?? now) : existing.decidedAt;
  const actedAt = fields.status === "done" ? now : existing.actedAt;

  db.prepare(
    "UPDATE action_items SET status=?, draft=?, decided_at=?, acted_at=? WHERE id=?",
  ).run(status, draft, decidedAt, actedAt, id);

  return { ...existing, status, draft, decidedAt, actedAt };
}

export function listWeeks(): string[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT DISTINCT week_of FROM action_items ORDER BY week_of DESC")
    .all() as { week_of: string }[];
  return rows.map((r) => r.week_of);
}

export function statsForWeek(weekOf: string): WeekStats {
  const items = listActionItemsForWeek(weekOf);
  const byKind: WeekStats["byKind"] = {
    like: { total: 0, done: 0 },
    comment: { total: 0, done: 0 },
    connect: { total: 0, done: 0 },
  };
  let pending = 0;
  let approved = 0;
  let rejected = 0;
  let done = 0;
  for (const it of items) {
    byKind[it.kind].total += 1;
    if (it.status === "done") byKind[it.kind].done += 1;
    if (it.status === "pending") pending += 1;
    else if (it.status === "approved") approved += 1;
    else if (it.status === "rejected") rejected += 1;
    else if (it.status === "done") done += 1;
  }
  return { weekOf, total: items.length, pending, approved, rejected, done, byKind };
}

/* ----------------------------------------------------------------------------
 * Helpers
 * -------------------------------------------------------------------------- */

function safeJsonArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function cryptoId(prefix: string): string {
  // Node 18+ provides global crypto.randomUUID().
  return `${prefix}_${crypto.randomUUID()}`;
}
