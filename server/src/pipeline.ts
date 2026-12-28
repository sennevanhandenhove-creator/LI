import type { Db } from './db.js';
import { getSetting, nextNumber, DEFAULT_SETTINGS } from './db.js';
import { extractIndicators, redactSensitive, type Indicator } from './indicators.js';
import { buildCandidate, matchAsset, type Candidate, type MatchInput } from './matching.js';
import type { AssetRow, ItemKind, RawItem, SourceRow } from './types.js';
import { encrypt, id, nowIso, parseJson, sha256 } from './util.js';
import { publish } from './events.js';
import { enqueueAlertNotifications } from './notify/index.js';

export interface IngestOptions {
  notify?: boolean;
  now?: Date;
  assets?: AssetRow[];
}

const ACTOR_SOURCE_TYPES = new Set(['forum', 'marketplace', 'stealer_market', 'telegram', 'discord', 'irc', 'paste']);
const ACTOR_KIND_FROM_ITEM: Partial<Record<ItemKind, string>> = {
  access_sale: 'initial_access_broker',
  stealer_log: 'stealer_operator',
  card_dump: 'carder',
  combolist: 'data_broker',
  credential_leak: 'data_broker',
  breach_db: 'data_broker',
  data_leak: 'data_broker',
  pii_leak: 'data_broker',
  source_code: 'data_broker',
};

export function loadAssets(db: Db): AssetRow[] {
  return db.prepare('SELECT * FROM assets WHERE enabled = 1').all() as AssetRow[];
}

function upsertActor(db: Db, handle: string, kind: ItemKind, source: SourceRow, seenAt: string): string {
  const existing = db.prepare('SELECT id, first_seen, last_seen FROM threat_actors WHERE handle = ? COLLATE NOCASE').get(handle) as
    | { id: string; first_seen: string | null; last_seen: string | null }
    | undefined;
  if (existing) {
    if (!existing.first_seen || seenAt < existing.first_seen) db.prepare('UPDATE threat_actors SET first_seen = ? WHERE id = ?').run(seenAt, existing.id);
    if (!existing.last_seen || seenAt > existing.last_seen) db.prepare('UPDATE threat_actors SET last_seen = ? WHERE id = ?').run(seenAt, existing.id);
    return existing.id;
  }
  const aid = id('act_');
  db.prepare(
    `INSERT INTO threat_actors(id, handle, kind, first_seen, last_seen, risk, reputation, description, synthetic)
     VALUES(?,?,?,?,?,?,?,?,?)`,
  ).run(aid, handle, ACTOR_KIND_FROM_ITEM[kind] ?? 'unknown', seenAt, seenAt, 30, 30, `Auto-profiled from activity on ${source.name}.`, source.synthetic);
  return aid;
}

export interface IngestResult {
  created: boolean;
  itemId?: string;
  alertIds: string[];
}

export function ingestItem(db: Db, source: SourceRow, raw: RawItem, opts: IngestOptions = {}): IngestResult {
  const now = opts.now ?? new Date();
  const assets = opts.assets ?? loadAssets(db);
  const tx = db.transaction((): IngestResult => {
    const dup = db.prepare('SELECT id FROM items WHERE source_id = ? AND external_id = ?').get(source.id, raw.externalId);
    if (dup) return { created: false, alertIds: [] };

    const rawText = `${raw.title}\n${raw.content ?? ''}`;
    const indicators: Indicator[] = extractIndicators(rawText);
    for (const e of raw.extraIndicators ?? []) indicators.push(e as Indicator);
    for (const c of raw.credentials ?? []) {
      if (c.email) indicators.push({ type: 'email', value: c.email.toLowerCase() });
      if (c.domain) indicators.push({ type: 'domain', value: c.domain.toLowerCase() });
    }
    if (raw.ransomware?.domain) indicators.push({ type: 'domain', value: raw.ransomware.domain.toLowerCase() });
    for (const c of raw.cards ?? []) indicators.push({ type: 'bin', value: c.bin.slice(0, 6) });
    const seen = new Set<string>();
    const uniqueIndicators = indicators.filter((i) => {
      const k = `${i.type}:${i.value}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });

    const title = redactSensitive(raw.title).slice(0, 300);
    const content = redactSensitive(raw.content ?? '').slice(0, 20000);
    const publishedAt = raw.publishedAt ?? now.toISOString();
    const collectedAt = now.toISOString();
    const itemId = id('itm_');
    const actorId = raw.author && ACTOR_SOURCE_TYPES.has(source.type) ? upsertActor(db, raw.author, raw.kind, source, publishedAt) : null;

    const info = db
      .prepare(
        `INSERT INTO items(id, source_id, external_id, kind, title, content, author, actor_id, url, published_at, collected_at, metadata, content_hash, language, synthetic)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(itemId, source.id, raw.externalId, raw.kind, title, content, raw.author ?? null, actorId, raw.url ?? null, publishedAt, collectedAt,
        JSON.stringify(raw.metadata ?? {}), sha256(`${title}\n${content}`), raw.language ?? source.language ?? null, source.synthetic);

    const indVals = uniqueIndicators.map((i) => i.value).join(' ');
    db.prepare('INSERT INTO items_fts(rowid, title, content, author, indicators) VALUES(?,?,?,?,?)').run(
      info.lastInsertRowid, title, content, raw.author ?? '', indVals,
    );
    const insInd = db.prepare('INSERT OR IGNORE INTO indicators(item_id, type, value) VALUES(?,?,?)');
    for (const i of uniqueIndicators) insInd.run(itemId, i.type, i.value);

    for (const c of raw.credentials ?? []) {
      db.prepare(
        `INSERT INTO credentials(id, item_id, source_id, email, username, domain, url, password_enc, has_cookies, cookie_count, stealer_family, machine_ip, country, os, captured_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(id('crd_'), itemId, source.id, c.email?.toLowerCase() ?? null, c.username ?? null, c.domain?.toLowerCase() ?? null, c.url ?? null,
        c.password ? encrypt(c.password) : null, c.hasCookies ? 1 : 0, c.cookieCount ?? 0, c.stealerFamily ?? null, c.machineIp ?? null,
        c.country ?? null, c.os ?? null, c.capturedAt ?? publishedAt);
    }
    for (const c of raw.cards ?? []) {
      db.prepare(
        `INSERT INTO cards(id, item_id, source_id, bin, last4, brand, card_type, issuer, country, expiry, has_cvv, price, captured_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(id('crd_'), itemId, source.id, c.bin, c.last4, c.brand ?? null, c.cardType ?? null, c.issuer ?? null, c.country ?? null,
        c.expiry ?? null, c.hasCvv ? 1 : 0, c.price ?? null, publishedAt);
    }
    if (raw.ransomware) {
      const r = raw.ransomware;
      db.prepare(
        `INSERT OR IGNORE INTO ransomware_victims(id, item_id, source_id, group_name, victim, domain, country, sector, discovered_at, attack_date, description, data_size, claim_url, reference_url, synthetic)
         VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(id('rv_'), itemId, source.id, r.group, r.victim, r.domain?.toLowerCase() ?? null, r.country ?? null, r.sector ?? null, publishedAt,
        r.attackDate ?? null, r.description ?? null, r.dataSize ?? null, r.claimUrl ?? null, r.referenceUrl ?? null, source.synthetic);
      db.prepare('INSERT OR IGNORE INTO ransomware_groups(name, synthetic) VALUES(?,?)').run(r.group, source.synthetic);
    }
    db.prepare('UPDATE sources SET item_count = item_count + 1 WHERE id = ?').run(source.id);

    const actorRep = actorId ? (db.prepare('SELECT reputation FROM threat_actors WHERE id = ?').get(actorId) as { reputation: number }).reputation : null;
    const input: MatchInput = {
      item: { id: itemId, kind: raw.kind, title, content, author: raw.author, url: raw.url, publishedAt, metadata: raw.metadata ?? {}, sourceId: source.id, sourceType: source.type, actorReputation: actorRep },
      indicators: uniqueIndicators,
      credentials: (raw.credentials ?? []).map((c) => ({ email: c.email, domain: c.domain, url: c.url, hasPassword: !!c.password, hasCookies: c.hasCookies, cookieCount: c.cookieCount, machineIp: c.machineIp })),
      cards: (raw.cards ?? []).map((c) => ({ bin: c.bin, last4: c.last4 })),
      ransomware: raw.ransomware ? { group: raw.ransomware.group, victim: raw.ransomware.victim, domain: raw.ransomware.domain, description: raw.ransomware.description } : null,
    };
    const alertIds = matchAndAlert(db, input, assets, { actorId, now });
    return { created: true, itemId, alertIds };
  });
  const res = tx();
  if (res.created && opts.notify !== false) {
    for (const aid of res.alertIds) afterAlertCreated(db, aid);
  }
  return res;
}

export function afterAlertCreated(db: Db, alertId: string) {
  const a = db.prepare('SELECT id, number, title, severity, category FROM alerts WHERE id = ?').get(alertId) as
    | { id: string; number: number; title: string; severity: string; category: string }
    | undefined;
  if (!a) return;
  publish({ type: 'alert.created', alert: a });
  if (getSetting(db, 'auto_notify', DEFAULT_SETTINGS.auto_notify)) {
    try {
      enqueueAlertNotifications(db, alertId);
    } catch (e) {
      console.error('notify enqueue failed', e);
    }
  }
}

function matchAndAlert(db: Db, input: MatchInput, assets: AssetRow[], ctx: { actorId: string | null; now: Date }): string[] {
  const minScore = getSetting(db, 'min_alert_score', DEFAULT_SETTINGS.min_alert_score);
  const created: string[] = [];
  for (const asset of assets) {
    const m = matchAsset(asset, input);
    if (!m) continue;
    const cand = buildCandidate(asset, input, m, ctx.now);
    if (cand.score < minScore) continue;
    const aid = insertAlert(db, cand, input, ctx);
    if (aid) created.push(aid);
  }
  return created;
}

function insertAlert(db: Db, cand: Candidate, input: MatchInput, ctx: { actorId: string | null; now: Date }): string | null {
  const aid = id('alr_');
  const ts = ctx.now.toISOString();
  const res = db
    .prepare(
      `INSERT OR IGNORE INTO alerts(id, number, asset_id, item_id, category, severity, score, status, title, summary, matched, score_breakdown, actor_id, source_id, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,'new',?,?,?,?,?,?,?,?)`,
    )
    .run(aid, nextNumber(db, 'alerts'), cand.assetId, input.item.id, cand.category, cand.severity, cand.score, cand.title, cand.summary,
      JSON.stringify(cand.hits), JSON.stringify(cand.breakdown), ctx.actorId, input.item.sourceId, ts, ts);
  if (res.changes === 0) return null;
  db.prepare('INSERT INTO alert_events(alert_id, type, actor, body, at) VALUES(?,?,?,?,?)').run(aid, 'created', 'system', `Alert raised by watchlist match (score ${cand.score})`, ts);
  return aid;
}

export function matchInputForItem(db: Db, itemId: string): MatchInput | null {
  const row = db
    .prepare(
      `SELECT i.*, s.type AS source_type, a.reputation AS actor_rep FROM items i JOIN sources s ON s.id = i.source_id
       LEFT JOIN threat_actors a ON a.id = i.actor_id WHERE i.id = ?`,
    )
    .get(itemId) as any;
  if (!row) return null;
  const inds = db.prepare('SELECT type, value FROM indicators WHERE item_id = ?').all(itemId) as Indicator[];
  const creds = db.prepare('SELECT email, domain, url, password_enc, has_cookies, cookie_count, machine_ip FROM credentials WHERE item_id = ?').all(itemId) as any[];
  const cards = db.prepare('SELECT bin, last4 FROM cards WHERE item_id = ?').all(itemId) as any[];
  const rv = db.prepare('SELECT group_name, victim, domain, description FROM ransomware_victims WHERE item_id = ?').get(itemId) as any;
  return {
    item: { id: row.id, kind: row.kind, title: row.title, content: row.content, author: row.author, url: row.url, publishedAt: row.published_at, metadata: parseJson(row.metadata, {}), sourceId: row.source_id, sourceType: row.source_type, actorReputation: row.actor_rep },
    indicators: inds,
    credentials: creds.map((c) => ({ email: c.email, domain: c.domain, url: c.url, hasPassword: !!c.password_enc, hasCookies: !!c.has_cookies, cookieCount: c.cookie_count, machineIp: c.machine_ip })),
    cards,
    ransomware: rv ? { group: rv.group_name, victim: rv.victim, domain: rv.domain, description: rv.description } : null,
  };
}

export function previewAsset(db: Db, asset: AssetRow, limit = 5000): { count: number; samples: { itemId: string; title: string; severity: string; score: number; publishedAt: string; snippet: string }[] } {
  const ids = db.prepare('SELECT id FROM items ORDER BY published_at DESC LIMIT ?').all(limit) as { id: string }[];
  const samples: { itemId: string; title: string; severity: string; score: number; publishedAt: string; snippet: string }[] = [];
  let count = 0;
  for (const { id: itemId } of ids) {
    const input = matchInputForItem(db, itemId);
    if (!input) continue;
    const m = matchAsset(asset, input);
    if (!m) continue;
    count++;
    if (samples.length < 8) {
      const cand = buildCandidate(asset, input, m);
      samples.push({ itemId, title: input.item.title, severity: cand.severity, score: cand.score, publishedAt: input.item.publishedAt, snippet: m.hits[0]?.snippet ?? '' });
    }
  }
  return { count, samples };
}

export function backfillAsset(db: Db, asset: AssetRow, opts: { notify?: boolean; limit?: number } = {}): number {
  const ids = db.prepare('SELECT id FROM items ORDER BY published_at DESC LIMIT ?').all(opts.limit ?? 20000) as { id: string }[];
  const minScore = getSetting(db, 'min_alert_score', DEFAULT_SETTINGS.min_alert_score);
  let created = 0;
  const now = new Date();
  const run = db.transaction(() => {
    for (const { id: itemId } of ids) {
      const input = matchInputForItem(db, itemId);
      if (!input) continue;
      const m = matchAsset(asset, input);
      if (!m) continue;
      const cand = buildCandidate(asset, input, m, now);
      if (cand.score < minScore) continue;
      const actor = (db.prepare('SELECT actor_id FROM items WHERE id = ?').get(itemId) as { actor_id: string | null }).actor_id;
      if (insertAlert(db, cand, input, { actorId: actor, now })) created++;
    }
  });
  run();
  return created;
}
