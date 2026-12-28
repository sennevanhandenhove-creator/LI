import { describe, expect, it } from 'vitest';
import { openDb } from '../db.js';
import { ingestItem } from '../pipeline.js';
import { decrypt } from '../util.js';
import type { SourceRow } from '../types.js';

function setup() {
  const db = openDb(':memory:');
  db.prepare("INSERT INTO sources(id,name,type,connector,created_at,synthetic) VALUES('s1','Test forum','forum','ingest','2024-01-01',0)").run();
  db.prepare("INSERT INTO assets(id,type,value,config,created_at,updated_at) VALUES('a1','domain','corp.example','{}','x','x')").run();
  db.prepare("INSERT INTO assets(id,type,value,config,created_at,updated_at) VALUES('a2','bin','411111','{}','x','x')").run();
  const source = db.prepare('SELECT * FROM sources WHERE id = ?').get('s1') as SourceRow;
  return { db, source };
}

describe('ingest pipeline', () => {
  it('stores items, dedupes, redacts PAN/SSN and raises alerts', () => {
    const { db, source } = setup();
    const raw = {
      externalId: 'x1', kind: 'card_dump' as const, title: 'cards for corp.example customers',
      content: 'sample 4111111111111111 12/29 ssn 078-05-1120', author: 'seller1', publishedAt: new Date().toISOString(),
      cards: [{ bin: '411111', last4: '1111' }],
    };
    const r1 = ingestItem(db, source, raw, { notify: false });
    expect(r1.created).toBe(true);
    expect(r1.alertIds).toHaveLength(2);
    expect(ingestItem(db, source, raw, { notify: false }).created).toBe(false);
    const item = db.prepare('SELECT * FROM items').get() as any;
    expect(item.content).not.toContain('4111111111111111');
    expect(item.content).toContain('411111******1111');
    expect(item.content).toContain('***-**-1120');
    expect(db.prepare("SELECT COUNT(*) c FROM indicators WHERE type='ssn'").get()).toEqual({ c: 1 });
    expect(db.prepare('SELECT * FROM threat_actors WHERE handle = ?').get('seller1')).toBeTruthy();
    const cats = (db.prepare('SELECT category FROM alerts').all() as { category: string }[]).map((c) => c.category).sort();
    expect(cats).toEqual(['card_fraud', 'card_fraud']);
  });

  it('encrypts stored passwords and alerts on credential domain matches', () => {
    const { db, source } = setup();
    const res = ingestItem(db, source, {
      externalId: 'x2', kind: 'stealer_log', title: 'RedLine logs', content: 'fresh logs',
      credentials: [{ email: 'bob@corp.example', domain: 'vpn.corp.example', password: 'Sup3rSecret!', hasCookies: true, cookieCount: 12 }],
    }, { notify: false });
    expect(res.alertIds).toHaveLength(1);
    const row = db.prepare('SELECT password_enc FROM credentials').get() as { password_enc: string };
    expect(row.password_enc).not.toContain('Sup3rSecret');
    expect(decrypt(row.password_enc)).toBe('Sup3rSecret!');
    const alert = db.prepare('SELECT * FROM alerts').get() as any;
    expect(alert.category).toBe('stealer_log');
    expect(alert.score).toBeGreaterThanOrEqual(65);
  });

  it('indexes items for full-text search', () => {
    const { db, source } = setup();
    ingestItem(db, source, { externalId: 'x3', kind: 'forum_post', title: 'Selling VPN access', content: 'fortinet gateway access for sale' }, { notify: false });
    const hit = db.prepare("SELECT i.id FROM items_fts JOIN items i ON i.rowid = items_fts.rowid WHERE items_fts MATCH ?").all('"fortinet"');
    expect(hit).toHaveLength(1);
  });
});
