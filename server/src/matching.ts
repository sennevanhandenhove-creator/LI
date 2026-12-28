import type { AlertCategory, AssetConfig, AssetRow, ItemKind } from './types.js';
import { escapeRegex, parseJson, type Severity } from './util.js';
import { normalizeDomain, refang, type Indicator } from './indicators.js';

export interface MatchItem {
  id: string;
  kind: ItemKind;
  title: string;
  content: string;
  author?: string | null;
  url?: string | null;
  publishedAt: string;
  metadata: Record<string, unknown>;
  sourceId: string;
  sourceType: string;
  actorReputation?: number | null;
}

export interface MatchCredential {
  email?: string | null;
  domain?: string | null;
  url?: string | null;
  hasPassword?: boolean;
  hasCookies?: boolean;
  cookieCount?: number;
  machineIp?: string | null;
}

export interface MatchCard {
  bin: string;
  last4: string;
}

export interface MatchInput {
  item: MatchItem;
  indicators: Indicator[];
  credentials: MatchCredential[];
  cards: MatchCard[];
  ransomware?: { group: string; victim: string; domain?: string | null; description?: string | null } | null;
}

export interface Hit {
  term: string;
  field: string;
  snippet: string;
}

export interface Candidate {
  assetId: string;
  category: AlertCategory;
  severity: Severity;
  score: number;
  title: string;
  summary: string;
  hits: Hit[];
  breakdown: { label: string; delta: number }[];
  matchedCredentials: number;
}

export function severityFromScore(score: number): Severity {
  if (score >= 85) return 'critical';
  if (score >= 70) return 'high';
  if (score >= 45) return 'medium';
  if (score >= 25) return 'low';
  return 'info';
}

function haystackOf(input: MatchInput): string {
  const { item, credentials, ransomware } = input;
  const parts = [item.title, item.content, item.author ?? '', item.url ?? ''];
  if (ransomware) parts.push(ransomware.victim, ransomware.domain ?? '', ransomware.description ?? '');
  for (const c of credentials) parts.push(c.email ?? '', c.domain ?? '', c.url ?? '');
  return refang(parts.join('\n'));
}

function snippetAround(text: string, index: number, len: number): string {
  const start = Math.max(0, index - 70);
  const end = Math.min(text.length, index + len + 70);
  return (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ') + (end < text.length ? '…' : '');
}

const regexCache = new Map<string, RegExp | null>();

function cachedRegex(key: string, build: () => RegExp): RegExp | null {
  if (regexCache.has(key)) return regexCache.get(key)!;
  let re: RegExp | null = null;
  try {
    re = build();
  } catch {
    re = null;
  }
  if (regexCache.size > 2000) regexCache.clear();
  regexCache.set(key, re);
  return re;
}

function domainRegex(domain: string) {
  return cachedRegex(`d:${domain}`, () => new RegExp(`(?<![a-z0-9-])${escapeRegex(domain)}(?![a-z0-9-])(?!\\.[a-z0-9])`, 'i'));
}

function phraseRegex(phrase: string) {
  return cachedRegex(`p:${phrase}`, () => {
    const words = phrase.trim().split(/[\s_.-]+/).filter(Boolean).map(escapeRegex);
    return new RegExp(`(?<![\\p{L}\\p{N}])${words.join('[\\s_.\\-]+')}(?![\\p{L}\\p{N}])`, 'iu');
  });
}

function userRegex(pattern: string) {
  if (pattern.length > 200) return null;
  return cachedRegex(`r:${pattern}`, () => new RegExp(pattern, 'i'));
}

function ipToInt(ip: string): number | null {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}

export function ipInRange(ip: string, range: string): boolean {
  const v = ipToInt(ip);
  if (v === null) return false;
  if (range.includes('/')) {
    const [base, bitsStr] = range.split('/');
    const bits = Number(bitsStr);
    const b = ipToInt(base);
    if (b === null || !(bits >= 0 && bits <= 32)) return false;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (v & mask) === (b & mask);
  }
  if (range.includes('-')) {
    const [a, z] = range.split('-').map((s) => ipToInt(s.trim()));
    return a !== null && z !== null && v >= a && v <= z;
  }
  return ipToInt(range) === v;
}

export function validateAssetValue(type: string, value: string, config: AssetConfig): string | null {
  const v = value.trim();
  if (!v) return 'Value is required';
  switch (type) {
    case 'domain':
      return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(normalizeDomain(v)) ? null : 'Enter a valid domain such as example.com';
    case 'bin':
      return /^\d{6,8}$/.test(v) ? null : 'BIN must be 6 to 8 digits';
    case 'swift':
      return /^[A-Za-z]{6}[A-Za-z0-9]{2}([A-Za-z0-9]{3})?$/.test(v) ? null : 'SWIFT/BIC must be 8 or 11 characters';
    case 'iban':
      return /^[A-Za-z]{2}\d{2}[A-Za-z0-9 ]{4,30}$/.test(v) ? null : 'Enter an IBAN or IBAN prefix (country code, check digits, bank code)';
    case 'ip_range': {
      const first = v.split(/[/-]/)[0].trim();
      return ipToInt(first) !== null ? null : 'Enter an IPv4 address, CIDR (203.0.113.0/24) or range (a.b.c.d-e.f.g.h)';
    }
    default:
      if (config.regex) {
        if (v.length > 200) return 'Regex too long';
        try {
          new RegExp(v);
        } catch {
          return 'Invalid regular expression';
        }
      }
      return null;
  }
}

function firstMatch(re: RegExp | null, text: string): { index: number; text: string } | null {
  if (!re) return null;
  const m = re.exec(text);
  return m ? { index: m.index, text: m[0] } : null;
}

export function matchAsset(asset: AssetRow, input: MatchInput): { hits: Hit[]; matchedCredentials: number } | null {
  const cfg = parseJson<AssetConfig>(asset.config, {});
  if (cfg.sourceTypes?.length && !cfg.sourceTypes.includes(input.item.sourceType)) return null;
  if (cfg.sourceIds?.length && !cfg.sourceIds.includes(input.item.sourceId)) return null;

  const hay = haystackOf(input);
  const hits: Hit[] = [];
  let matchedCredentials = 0;
  const value = asset.value.trim();

  switch (asset.type) {
    case 'domain': {
      const dom = normalizeDomain(value);
      const re = domainRegex(dom);
      const m = firstMatch(re, hay);
      if (m) hits.push({ term: dom, field: 'text', snippet: snippetAround(hay, m.index, m.text.length) });
      for (const c of input.credentials) {
        const hosts = [c.domain, c.email?.split('@')[1], c.url ? safeHost(c.url) : null].filter(Boolean) as string[];
        if (hosts.some((h) => h === dom || h.endsWith('.' + dom))) matchedCredentials++;
      }
      if (matchedCredentials > 0 && !hits.length) hits.push({ term: dom, field: 'credentials', snippet: `${matchedCredentials} credential record(s) for ${dom}` });
      if (input.ransomware?.domain && normalizeDomain(input.ransomware.domain) === dom) {
        hits.push({ term: dom, field: 'ransomware_victim', snippet: `Victim domain ${dom} claimed by ${input.ransomware.group}` });
      }
      break;
    }
    case 'keyword':
    case 'brand':
    case 'product':
    case 'code_repo': {
      const terms = [value, ...(cfg.aliases ?? [])].filter(Boolean);
      for (const t of terms) {
        const re = cfg.regex && t === value ? userRegex(t) : phraseRegex(t);
        const m = firstMatch(re, hay);
        if (m) {
          hits.push({ term: t, field: 'text', snippet: snippetAround(hay, m.index, m.text.length) });
          break;
        }
      }
      break;
    }
    case 'vip': {
      const names = [value, ...(cfg.aliases ?? [])].filter(Boolean);
      for (const n of names) {
        const m = firstMatch(phraseRegex(n), hay);
        if (m) {
          hits.push({ term: n, field: 'text', snippet: snippetAround(hay, m.index, m.text.length) });
          break;
        }
      }
      const emails = (cfg.emails ?? []).map((e) => e.toLowerCase());
      for (const e of emails) {
        const inInd = input.indicators.some((i) => i.type === 'email' && i.value === e);
        const credHit = input.credentials.filter((c) => c.email?.toLowerCase() === e);
        if (inInd || credHit.length) {
          hits.push({ term: e, field: credHit.length ? 'credentials' : 'text', snippet: `Account ${e} present in leaked data` });
          matchedCredentials += credHit.length;
        }
      }
      const digitsHay = hay.replace(/\D/g, '');
      for (const p of cfg.phones ?? []) {
        const d = p.replace(/\D/g, '');
        if (d.length >= 7 && digitsHay.includes(d)) hits.push({ term: p, field: 'text', snippet: `Phone number ${p} present` });
      }
      break;
    }
    case 'bin': {
      const bin = value.replace(/\D/g, '');
      const n = Math.min(bin.length, 6);
      const cardHits = input.cards.filter((c) => c.bin.slice(0, n) === bin.slice(0, n) && (bin.length <= c.bin.length ? c.bin.startsWith(bin) : bin.startsWith(c.bin)));
      if (cardHits.length) hits.push({ term: bin, field: 'cards', snippet: `${cardHits.length} card(s) with BIN ${bin}` });
      else if (input.indicators.some((i) => i.type === 'bin' && i.value.startsWith(bin.slice(0, 6)))) {
        hits.push({ term: bin, field: 'text', snippet: `Card number with BIN ${bin} found in listing` });
      }
      matchedCredentials = cardHits.length;
      break;
    }
    case 'swift': {
      const sw = value.toUpperCase();
      const re = cachedRegex(`s:${sw}`, () => new RegExp(`\\b${escapeRegex(sw)}(?:[A-Z0-9]{3})?\\b`));
      const m = firstMatch(re, hay.toUpperCase());
      if (m) hits.push({ term: sw, field: 'text', snippet: snippetAround(hay, m.index, m.text.length) });
      break;
    }
    case 'iban': {
      const ib = value.replace(/\s+/g, '').toUpperCase();
      const direct = input.indicators.find((i) => i.type === 'iban' && i.value.startsWith(ib));
      if (direct) hits.push({ term: ib, field: 'text', snippet: `IBAN ${direct.value.slice(0, 8)}… present` });
      else if (ib.length >= 8) {
        const squashed = hay.replace(/\s+/g, '').toUpperCase();
        const idx = squashed.indexOf(ib);
        if (idx >= 0) hits.push({ term: ib, field: 'text', snippet: `IBAN prefix ${ib} present` });
      }
      break;
    }
    case 'ip_range': {
      const ips = new Set<string>();
      for (const i of input.indicators) if (i.type === 'ip') ips.add(i.value);
      for (const c of input.credentials) if (c.machineIp) ips.add(c.machineIp);
      for (const ip of ips) {
        if (ipInRange(ip, value)) {
          hits.push({ term: value, field: 'ip', snippet: `IP ${ip} within monitored range ${value}` });
          break;
        }
      }
      break;
    }
  }

  if (!hits.length) return null;
  for (const ex of cfg.excludes ?? []) {
    if (ex && hay.toLowerCase().includes(ex.toLowerCase())) return null;
  }
  return { hits, matchedCredentials };
}

function safeHost(url: string): string | null {
  try {
    return normalizeDomain(new URL(url.includes('://') ? url : `http://${url}`).hostname);
  } catch {
    return null;
  }
}

export function categoryFor(kind: ItemKind, assetType: string): AlertCategory {
  if (assetType === 'vip') return 'vip_exposure';
  switch (kind) {
    case 'stealer_log':
      return 'stealer_log';
    case 'credential_leak':
    case 'combolist':
      return 'credential_leak';
    case 'breach_db':
    case 'data_leak':
    case 'source_code':
    case 'pii_leak':
    case 'paste':
      return 'data_leak';
    case 'card_dump':
      return 'card_fraud';
    case 'ransomware_post':
      return 'ransomware';
    case 'access_sale':
      return 'access_sale';
    default:
      return assetType === 'bin' ? 'card_fraud' : 'brand_mention';
  }
}

const BASE_SCORE: Record<AlertCategory, number> = {
  stealer_log: 56,
  credential_leak: 48,
  data_leak: 54,
  card_fraud: 52,
  ransomware: 78,
  access_sale: 74,
  vip_exposure: 58,
  brand_mention: 24,
};

export function buildCandidate(asset: AssetRow, input: MatchInput, matched: { hits: Hit[]; matchedCredentials: number }, now = new Date()): Candidate {
  const { item } = input;
  const category = categoryFor(item.kind, asset.type);
  const breakdown: { label: string; delta: number }[] = [{ label: `Base score (${category.replace('_', ' ')})`, delta: BASE_SCORE[category] }];
  const add = (label: string, delta: number) => {
    if (delta) breakdown.push({ label, delta });
  };

  const hasClear = input.credentials.some((c) => c.hasPassword);
  const cookies = input.credentials.some((c) => c.hasCookies);
  if (matched.matchedCredentials > 0) {
    if (hasClear) add('Cleartext password recovered', 5);
    if (cookies) add('Live session cookies present', 8);
    add('Affected account volume', Math.min(8, Math.round(Math.log2(matched.matchedCredentials + 1) * 2)));
  }
  if (input.ransomware?.domain && matched.hits.some((h) => h.field === 'ransomware_victim')) add('Monitored domain is a named victim', 14);
  if (typeof item.metadata.price === 'number' || item.kind === 'access_sale') add('Offered for sale', 5);
  if (item.metadata.verified === true) add('Seller/sample verified by platform', 4);
  if ((input.item.actorReputation ?? 0) >= 70) add('High-reputation threat actor', 6);
  if (asset.type === 'vip') add('VIP asset', 5);
  const ageH = (now.getTime() - new Date(item.publishedAt).getTime()) / 3_600_000;
  if (ageH <= 48) add('Fresh (under 48 hours)', 5);
  else if (ageH > 24 * 90) add('Older than 90 days', -12);
  else if (ageH > 24 * 30) add('Older than 30 days', -5);
  if (asset.type === 'keyword' || asset.type === 'brand') add('Keyword-level match', -4);
  add('Asset priority boost', asset.severity_boost);

  const score = Math.max(0, Math.min(100, breakdown.reduce((s, b) => s + b.delta, 0)));
  const severity = severityFromScore(score);
  const label = asset.label || asset.value;

  let title: string;
  switch (category) {
    case 'stealer_log':
      title = `Stealer log exposes ${matched.matchedCredentials || 'credentials'} account${matched.matchedCredentials === 1 ? '' : 's'} for ${label}`;
      break;
    case 'credential_leak':
      title = `Credential leak contains ${matched.matchedCredentials || 'new'} ${label} account${matched.matchedCredentials === 1 ? '' : 's'}`;
      break;
    case 'ransomware':
      title = input.ransomware ? `${input.ransomware.victim} listed on ${input.ransomware.group} leak site` : item.title;
      break;
    case 'card_fraud':
      title = `Payment cards matching ${label} offered for sale`;
      break;
    case 'vip_exposure':
      title = `VIP exposure: ${label} - ${item.title}`;
      break;
    default:
      title = item.title;
  }
  const terms = [...new Set(matched.hits.map((h) => h.term))].join(', ');
  const summary = `${item.kind.replace(/_/g, ' ')} matched monitored ${asset.type.replace('_', ' ')} "${label}" (${terms}). ${matched.hits[0]?.snippet ?? ''}`.trim();

  return { assetId: asset.id, category, severity, score, title: title.slice(0, 220), summary, hits: matched.hits, breakdown, matchedCredentials: matched.matchedCredentials };
}
