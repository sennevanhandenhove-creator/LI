import { describe, expect, it } from 'vitest';
import { buildCandidate, ipInRange, matchAsset, severityFromScore, validateAssetValue, type MatchInput } from '../matching.js';
import type { AssetRow } from '../types.js';

const asset = (type: string, value: string, config: object = {}, boost = 0): AssetRow => ({
  id: 'a1', type: type as any, value, label: null, enabled: 1, severity_boost: boost, config: JSON.stringify(config), notes: null, created_by: null, created_at: '', updated_at: '',
});

const input = (over: Partial<MatchInput> & { text?: string } = {}): MatchInput => ({
  item: { id: 'i1', kind: 'chatter', title: over.text ?? 'hello', content: over.text ?? '', publishedAt: new Date().toISOString(), metadata: {}, sourceId: 's1', sourceType: 'forum' },
  indicators: [], credentials: [], cards: [], ...over,
});

describe('watchlist matching', () => {
  it('matches domains on word boundaries including subdomains and emails', () => {
    const a = asset('domain', 'corp.example');
    expect(matchAsset(a, input({ text: 'dump of vpn.corp.example users' }))).not.toBeNull();
    expect(matchAsset(a, input({ text: 'mail bob@corp.example' }))).not.toBeNull();
    expect(matchAsset(a, input({ text: 'notcorp.example is unrelated' }))).toBeNull();
    expect(matchAsset(a, input({ text: 'corp.example.evil.com phishing' }))).toBeNull();
    expect(matchAsset(a, input({ text: 'hxxps://corp[.]example/login' }))).not.toBeNull();
  });

  it('matches credential records by email domain and counts them', () => {
    const a = asset('domain', 'corp.example');
    const m = matchAsset(a, input({ text: 'logs', credentials: [{ email: 'a@corp.example' }, { email: 'b@gmail.com' }, { domain: 'sso.corp.example' }] }));
    expect(m?.matchedCredentials).toBe(2);
  });

  it('supports aliases, excludes, regex and source scoping on keywords', () => {
    const a = asset('brand', 'Northwind Financial', { aliases: ['NWF Bank'], excludes: ['Northwind Traders'] });
    expect(matchAsset(a, input({ text: 'selling nwf-bank customers' }))).not.toBeNull();
    expect(matchAsset(a, input({ text: 'Northwind Financial and Northwind Traders' }))).toBeNull();
    expect(matchAsset(asset('keyword', 'acme\\s+corp\\d+', { regex: true }), input({ text: 'ACME   Corp42 leak' }))).not.toBeNull();
    expect(matchAsset(asset('keyword', 'acme', { sourceTypes: ['telegram'] }), input({ text: 'acme' }))).toBeNull();
    expect(matchAsset(asset('keyword', 'acme', { sourceTypes: ['forum'] }), input({ text: 'acme' }))).not.toBeNull();
  });

  it('matches BIN, SWIFT, IBAN prefix and IP ranges', () => {
    expect(matchAsset(asset('bin', '411111'), input({ cards: [{ bin: '411111', last4: '1111' }] }))).not.toBeNull();
    expect(matchAsset(asset('bin', '411111'), input({ cards: [{ bin: '555555', last4: '1111' }] }))).toBeNull();
    expect(matchAsset(asset('swift', 'NWFIUS33'), input({ text: 'wire to NWFIUS33XXX today' }))).not.toBeNull();
    expect(matchAsset(asset('iban', 'GB82WEST'), input({ indicators: [{ type: 'iban', value: 'GB82WEST12345698765432' }] }))).not.toBeNull();
    expect(matchAsset(asset('ip_range', '203.0.113.0/24'), input({ indicators: [{ type: 'ip', value: '203.0.113.55' }] }))).not.toBeNull();
    expect(matchAsset(asset('ip_range', '203.0.113.0/24'), input({ credentials: [{ machineIp: '203.0.113.9' }] }))).not.toBeNull();
    expect(matchAsset(asset('ip_range', '203.0.113.0/24'), input({ indicators: [{ type: 'ip', value: '203.0.114.1' }] }))).toBeNull();
  });

  it('matches VIPs by name, email and phone', () => {
    const a = asset('vip', 'Amelia Hartwell', { emails: ['amelia.hartwell@corp.example'], phones: ['+1 212 555 0148'] });
    expect(matchAsset(a, input({ text: 'target: amelia hartwell, CEO' }))).not.toBeNull();
    expect(matchAsset(a, input({ text: 'x', credentials: [{ email: 'amelia.hartwell@corp.example' }] }))?.matchedCredentials).toBe(1);
    expect(matchAsset(a, input({ text: 'call 12125550148 now' }))).not.toBeNull();
  });

  it('ipInRange handles cidr, range and single', () => {
    expect(ipInRange('10.0.0.5', '10.0.0.0/24')).toBe(true);
    expect(ipInRange('10.0.1.5', '10.0.0.0/24')).toBe(false);
    expect(ipInRange('10.0.0.5', '10.0.0.1-10.0.0.9')).toBe(true);
    expect(ipInRange('10.0.0.5', '10.0.0.5')).toBe(true);
  });

  it('scores and grades alerts with an explainable breakdown', () => {
    const a = asset('domain', 'corp.example');
    const inp = input({ text: 'stealer', credentials: [{ email: 'a@corp.example', hasPassword: true, hasCookies: true }] });
    inp.item.kind = 'stealer_log';
    const m = matchAsset(a, inp)!;
    const c = buildCandidate(a, inp, m);
    expect(c.category).toBe('stealer_log');
    expect(c.score).toBeGreaterThanOrEqual(70);
    expect(c.breakdown.some((b) => b.label.includes('session cookies'))).toBe(true);
    const mention = input({ text: 'corp.example mentioned' });
    expect(buildCandidate(a, mention, matchAsset(a, mention)!).severity).not.toBe('critical');
    expect(severityFromScore(90)).toBe('critical');
    expect(severityFromScore(10)).toBe('info');
  });

  it('validates asset values', () => {
    expect(validateAssetValue('domain', 'not a domain', {})).toBeTruthy();
    expect(validateAssetValue('domain', 'example.com', {})).toBeNull();
    expect(validateAssetValue('bin', '12345', {})).toBeTruthy();
    expect(validateAssetValue('keyword', '(', { regex: true })).toBeTruthy();
    expect(validateAssetValue('ip_range', '203.0.113.0/24', {})).toBeNull();
  });
});
