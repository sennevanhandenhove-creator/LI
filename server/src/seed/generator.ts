import type { CardIn, CredentialIn, ItemKind, RawItem, SourceRow } from '../types.js';
import { cardBrand } from '../indicators.js';
import { COUNTRIES, ORG, POPULAR_SERVICES, RANSOM_GROUPS, STEALER_FAMILIES, THIRD_PARTIES } from './world.js';

export type Rng = () => number;

const pick = <T>(r: Rng, a: readonly T[]): T => a[Math.floor(r() * a.length)];
const int = (r: Rng, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
const chance = (r: Rng, p: number) => r() < p;
const hex = (r: Rng, n: number) => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(r() * 16)]).join('');

const FIRST = ['james', 'maria', 'chen', 'olga', 'ahmed', 'lucia', 'peter', 'anna', 'ivan', 'sara', 'david', 'emma', 'carlos', 'nina', 'omar', 'julia', 'viktor', 'amy', 'raj', 'elena'];
const LAST = ['smith', 'garcia', 'wang', 'ivanova', 'khan', 'rossi', 'novak', 'kim', 'silva', 'mueller', 'brown', 'lopez', 'petrov', 'nguyen', 'jones', 'costa', 'dubois', 'ali'];
const WORDS = ['summer', 'winter', 'dragon', 'monkey', 'football', 'welcome', 'princess', 'qwerty', 'letmein', 'sunshine', 'master', 'shadow', 'freedom', 'ninja', 'cookie'];
const MAIL_DOMAINS = ['gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'proton.me', 'icloud.com', 'mail.ru', 'web.de'];

export function fakePassword(r: Rng): string {
  const w = pick(r, WORDS);
  const style = int(r, 0, 3);
  if (style === 0) return `${w[0].toUpperCase()}${w.slice(1)}${int(r, 1970, 2025)}!`;
  if (style === 1) return `${w}${int(r, 1, 9999)}`;
  if (style === 2) return `${w}_${pick(r, WORDS)}${int(r, 10, 99)}`;
  return `${hex(r, 10)}`;
}

function luhnDigit(partial: string): string {
  let sum = 0;
  let alt = true;
  for (let i = partial.length - 1; i >= 0; i--) {
    let n = partial.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return String((10 - (sum % 10)) % 10);
}

export function fakePan(r: Rng, bin: string): string {
  const len = bin.startsWith('3') ? 15 : 16;
  let s = bin;
  while (s.length < len - 1) s += int(r, 0, 9);
  return s + luhnDigit(s);
}

export function makeIban(r: Rng, prefix: string): string {
  const cc = prefix.slice(0, 2);
  const bankPart = prefix.slice(4);
  let bban = bankPart;
  while (bban.length < 18) bban += int(r, 0, 9);
  const numeric = (s: string) => s.split('').map((c) => (c >= 'A' ? String(c.charCodeAt(0) - 55) : c)).join('');
  const rearranged = numeric(bban + cc + '00');
  let rem = 0;
  for (const d of rearranged) rem = (rem * 10 + (d.charCodeAt(0) - 48)) % 97;
  const check = String(98 - rem).padStart(2, '0');
  return cc + check + bban;
}

export function randomIp(r: Rng): string {
  return `${pick(r, [31, 37, 45, 78, 82, 91, 95, 109, 176, 185, 188, 201])}.${int(r, 1, 254)}.${int(r, 1, 254)}.${int(r, 1, 254)}`;
}

export interface GenContext {
  rng: Rng;
  source: SourceRow;
  ts: Date;
  target: boolean;
  actor?: string;
  seq: number;
}

const SOURCE_KINDS: Record<string, [ItemKind, number][]> = {
  forum: [['forum_post', 40], ['access_sale', 15], ['data_leak', 15], ['source_code', 5], ['combolist', 10], ['credential_leak', 10], ['pii_leak', 5]],
  marketplace: [['market_listing', 25], ['card_dump', 30], ['access_sale', 20], ['data_leak', 25]],
  stealer_market: [['stealer_log', 88], ['credential_leak', 12]],
  telegram: [['chatter', 40], ['stealer_log', 20], ['combolist', 15], ['card_dump', 10], ['data_leak', 10], ['access_sale', 5]],
  discord: [['chatter', 70], ['data_leak', 10], ['access_sale', 10], ['card_dump', 10]],
  irc: [['chatter', 88], ['data_leak', 12]],
  paste: [['paste', 65], ['credential_leak', 35]],
  ransomware_leak: [['ransomware_post', 100]],
  news: [['news', 100]],
  breach_db: [['breach_db', 100]],
};

export function pickKind(r: Rng, sourceType: string): ItemKind {
  const table = SOURCE_KINDS[sourceType] ?? [['chatter', 100]];
  const total = table.reduce((s, [, w]) => s + w, 0);
  let x = r() * total;
  for (const [k, w] of table) {
    x -= w;
    if (x <= 0) return k;
  }
  return table[0][0];
}

function emailFor(r: Rng, domain: string) {
  return `${pick(r, FIRST)}.${pick(r, LAST)}${chance(r, 0.3) ? int(r, 1, 99) : ''}@${domain}`;
}

function buildCredentials(c: GenContext, count: number, opts: { cookies: boolean; family?: string; orgDomain?: boolean; vip?: boolean; machineInRange?: boolean }): CredentialIn[] {
  const { rng: r } = c;
  const out: CredentialIn[] = [];
  const family = opts.family ?? pick(r, STEALER_FAMILIES);
  const country = pick(r, COUNTRIES);
  for (let i = 0; i < count; i++) {
    const mixed = i % 3 === 0;
    const service = pick(r, POPULAR_SERVICES);
    const email = mixed ? emailFor(r, pick(r, MAIL_DOMAINS)) : emailFor(r, pick(r, [...MAIL_DOMAINS, ...THIRD_PARTIES.map((t) => t.domain)]));
    out.push({
      email, username: email.split('@')[0], domain: service, url: `https://${service}/login`, password: fakePassword(r),
      hasCookies: opts.cookies && chance(r, 0.6), cookieCount: opts.cookies ? int(r, 3, 40) : 0, stealerFamily: family,
      machineIp: randomIp(r), country, os: pick(r, ['Windows 10 Pro', 'Windows 11 Home', 'Windows 10 Home', 'macOS 14']),
    });
  }
  if (opts.orgDomain) {
    const n = int(r, 1, 5);
    for (let i = 0; i < n; i++) {
      const emp = pick(r, ORG.employees);
      const dom = pick(r, ORG.domains);
      const svc = pick(r, ['vpn.northwindfinancial.example', 'sso.northwindfinancial.example', 'mail.northwindfinancial.example', 'portal.nwf-online.example', 'app.okta.com']);
      out.push({
        email: emp.email, username: emp.email.split('@')[0], domain: svc.endsWith('okta.com') ? svc : svc, url: `https://${svc}/login`, password: fakePassword(r),
        hasCookies: opts.cookies && chance(r, 0.8), cookieCount: int(r, 8, 45), stealerFamily: family, machineIp: opts.machineInRange ? `203.0.113.${int(r, 2, 250)}` : randomIp(r),
        country: 'US', os: 'Windows 11 Pro',
      });
      void dom;
    }
  }
  if (opts.vip) {
    const v = pick(r, ORG.vips);
    out.push({ email: v.email, username: v.email.split('@')[0], domain: 'login.microsoftonline.com', url: 'https://login.microsoftonline.com', password: fakePassword(r), hasCookies: true, cookieCount: int(r, 10, 30), stealerFamily: family, machineIp: randomIp(r), country: 'US', os: 'Windows 11 Pro' });
  }
  return out;
}

function priceFmt(n: number) {
  return `$${n.toLocaleString('en-US')}`;
}

type Gen = (c: GenContext) => RawItem;

const TEMPLATES: Record<ItemKind, Gen> = {
  stealer_log(c) {
    const { rng: r } = c;
    const family = pick(r, STEALER_FAMILIES);
    const count = int(r, 6, 40);
    const target = c.target;
    const inRange = target && chance(r, 0.3);
    const creds = buildCredentials(c, count, { cookies: true, family, orgDomain: target, vip: target && chance(r, 0.15), machineInRange: inRange });
    const hosts = [...new Set(creds.map((x) => x.domain!))].slice(0, 8);
    const logs = int(r, 120, 5200);
    const tg = c.source.type === 'telegram';
    return {
      externalId: `log-${c.seq}-${hex(r, 6)}`, kind: 'stealer_log',
      title: tg ? `Free ${family} logs drop #${int(r, 10, 990)} - ${logs} hosts` : `${family} logs batch ${c.ts.toISOString().slice(0, 10)} - ${logs} machines`,
      content: `Fresh ${family} stealer logs, ${logs} machines. Includes saved browser passwords, autofill, session cookies and wallet files. Notable domains in this batch: ${hosts.join(', ')}. ${tg ? 'Join the private channel for the full cloud.' : `Price: ${priceFmt(int(r, 15, 900))} per log / ${priceFmt(int(r, 300, 4000))} for the batch.`} Screenshot of the panel attached.`,
      author: c.actor, url: `${c.source.url ?? 'http://source.example'}/logs/${hex(r, 8)}`, publishedAt: c.ts.toISOString(),
      metadata: { family, logs, price: tg ? undefined : int(r, 15, 900), cookies: true }, credentials: creds,
    };
  },
  credential_leak(c) {
    const { rng: r } = c;
    const creds = buildCredentials(c, int(r, 8, 30), { cookies: false, orgDomain: c.target, vip: c.target && chance(r, 0.2) }).map((x) => ({ ...x, hasCookies: false, cookieCount: 0, stealerFamily: undefined, machineIp: undefined, os: undefined }));
    return {
      externalId: `cl-${c.seq}-${hex(r, 6)}`, kind: 'credential_leak', title: `${int(r, 2, 80)}k fresh ${pick(r, ['corporate', 'banking', 'SaaS', 'VPN', 'SSO'])} credentials leaked`,
      content: `Credential dump collected from phishing kits and reuse attacks. Format email:password, deduplicated and checked. Contains accounts from ${creds.slice(0, 5).map((x) => x.email!.split('@')[1]).join(', ')} and more.`,
      author: c.actor, url: `${c.source.url ?? 'http://source.example'}/t/${hex(r, 8)}`, publishedAt: c.ts.toISOString(), metadata: { lines: int(r, 2000, 80000) }, credentials: creds,
    };
  },
  combolist(c) {
    const { rng: r } = c;
    const creds = buildCredentials(c, int(r, 10, 40), { cookies: false, orgDomain: c.target }).map((x) => ({ ...x, hasCookies: false, cookieCount: 0, stealerFamily: undefined, machineIp: undefined, os: undefined }));
    const millions = (int(r, 5, 400) / 10).toFixed(1);
    return {
      externalId: `combo-${c.seq}-${hex(r, 6)}`, kind: 'combolist', title: `[${pick(r, ['HQ', 'FRESH', 'PRIVATE'])}] ${millions}M email:pass combolist - ${pick(r, ['EU', 'US', 'WORLDWIDE', 'LATAM'])}`,
      content: `Combo ${millions}M lines, mail access checked, sorted by domain. Download link in the first comment. Sample domains: ${creds.slice(0, 4).map((x) => x.email!.split('@')[1]).join(', ')}.`,
      author: c.actor, url: `${c.source.url ?? 'http://source.example'}/combo/${hex(r, 6)}`, publishedAt: c.ts.toISOString(), metadata: { lines: Math.round(Number(millions) * 1e6) }, credentials: creds,
    };
  },
  access_sale(c) {
    const { rng: r } = c;
    const tp = pick(r, THIRD_PARTIES);
    const rev = pick(r, ['$50M', '$120M', '$300M', '$1.2B', '$4B']);
    const kind = pick(r, ['VPN (Fortinet)', 'RDP + domain user', 'Citrix gateway', 'Webshell + local admin', 'Okta admin session', 'Global Protect VPN']);
    const price = int(r, 4, 80) * 100;
    const t = c.target;
    const sector = t ? 'Financial Services' : tp.sector;
    const org = t ? `${ORG.name} (${pick(r, ORG.domains).replace('.', '[.]')})` : null;
    return {
      externalId: `acc-${c.seq}-${hex(r, 6)}`, kind: 'access_sale', title: `[SELL] ${kind} access - ${sector} - ${t ? 'US' : tp.country} - revenue ${rev}`,
      content: `Selling ${kind} access to a ${sector.toLowerCase()} company${t ? '' : ` in ${tp.country}`}, revenue ${rev}. ${t ? `Company: ${org}. ` : ''}Privilege: domain user, EDR present (not blocking). Price ${priceFmt(price)}, escrow accepted, contact via Jabber/Tox. Proof of access provided to verified buyers.`,
      author: c.actor, url: `${c.source.url ?? 'http://source.example'}/sale/${hex(r, 8)}`, publishedAt: c.ts.toISOString(), metadata: { price, revenue: rev, verified: chance(r, 0.4) },
    };
  },
  data_leak(c) {
    const { rng: r } = c;
    const tp = pick(r, THIRD_PARTIES);
    const rows = int(r, 20, 4000) * 1000;
    const iban = makeIban(r, c.target ? ORG.ibanPrefix : `${pick(r, ['DE', 'FR', 'GB', 'ES'])}00XXXX${int(r, 1000, 9999)}`);
    const name = c.target ? ORG.name : tp.name;
    const ssn = c.target && chance(r, 0.5) ? '078-05-1120' : `${int(r, 100, 665)}-${int(r, 10, 99)}-${int(r, 1000, 9999)}`;
    return {
      externalId: `dl-${c.seq}-${hex(r, 6)}`, kind: 'data_leak', title: `${name} customer database - ${(rows / 1000).toLocaleString('en-US')}k records`,
      content: `Selling a full dump of ${name}. Fields: full name, email, phone, address, DOB, ${c.target ? 'IBAN, ' : ''}hashed passwords. ${rows.toLocaleString('en-US')} rows.\nSample record: ${pick(r, FIRST)} ${pick(r, LAST)}, ${emailFor(r, c.target ? ORG.domains[0] : tp.domain)}, IBAN ${iban}, SSN ${ssn}.\nContact for price. Sample available on request.`,
      author: c.actor, url: `${c.source.url ?? 'http://source.example'}/db/${hex(r, 8)}`, publishedAt: c.ts.toISOString(), metadata: { rows, price: int(r, 5, 60) * 100 },
    };
  },
  pii_leak(c) {
    const { rng: r } = c;
    const tp = pick(r, THIRD_PARTIES);
    return {
      externalId: `pii-${c.seq}-${hex(r, 6)}`, kind: 'pii_leak', title: `${c.target ? ORG.name : tp.name} employee PII exposed`,
      content: `Employee roster with names, work emails (${c.target ? '@' + ORG.domains[0] : '@' + tp.domain}), phone numbers and job titles. ${c.target ? `Includes executives: ${ORG.vips.map((v) => v.name).join(', ')}. ` : ''}Useful for social engineering.`,
      author: c.actor, publishedAt: c.ts.toISOString(), url: `${c.source.url ?? 'http://source.example'}/pii/${hex(r, 8)}`, metadata: {},
    };
  },
  source_code(c) {
    const { rng: r } = c;
    const tp = pick(r, THIRD_PARTIES);
    const repo = c.target ? `${ORG.repo}/${pick(r, ['mobile-app', 'payments-core', 'infra-terraform'])}` : `github.com/${tp.domain.split('.')[0]}/${pick(r, ['api', 'portal', 'billing'])}`;
    return {
      externalId: `src-${c.seq}-${hex(r, 6)}`, kind: 'source_code', title: `Leaked internal repo: ${repo.split('/').slice(1).join('/')}`,
      content: `Full clone of ${repo}, includes .env files with cloud keys, CI secrets and internal documentation. ${c.target ? `Product: ${ORG.product}.` : ''} Archive ${int(r, 40, 900)} MB.`,
      author: c.actor, publishedAt: c.ts.toISOString(), url: `${c.source.url ?? 'http://source.example'}/code/${hex(r, 8)}`, metadata: { sizeMb: int(r, 40, 900) },
    };
  },
  paste(c) {
    const { rng: r } = c;
    return {
      externalId: `paste-${c.seq}-${hex(r, 6)}`, kind: 'paste', title: `Paste ${hex(r, 8)} - ${pick(r, ['config dump', 'emails', 'API keys', 'internal wiki export'])}`,
      content: `Anonymous paste containing ${pick(r, ['configuration files', 'employee mailboxes', 'service account tokens'])}. ${c.target ? `References ${pick(r, ORG.domains)} and internal host ${randomIp(r)}.` : ''} sha256:${hex(r, 64)}`,
      author: undefined, publishedAt: c.ts.toISOString(), url: `${c.source.url ?? 'http://paste.example'}/${hex(r, 10)}`, metadata: {},
    };
  },
  card_dump(c) {
    const { rng: r } = c;
    const cards: CardIn[] = [];
    const pans: string[] = [];
    const n = int(r, 4, 14);
    for (let i = 0; i < n; i++) {
      const bin = c.target && i < 4 ? pick(r, ORG.bins) : pick(r, ['4532', '4916', '5412', '5105', '3782', '6011', '4024']) + int(r, 10, 99);
      const pan = fakePan(r, bin);
      pans.push(pan);
      cards.push({ bin: pan.slice(0, 6), last4: pan.slice(-4), brand: cardBrand(pan), cardType: pick(r, ['credit', 'debit']), issuer: c.target && i < 4 ? ORG.name : pick(r, ['Meridian Bank', 'Atlas Card Services', 'Sunrise Bank', 'Redwood Capital']), country: pick(r, COUNTRIES), expiry: `${String(int(r, 1, 12)).padStart(2, '0')}/${int(r, 27, 30)}`, hasCvv: chance(r, 0.8), price: int(r, 4, 45) });
    }
    return {
      externalId: `cc-${c.seq}-${hex(r, 6)}`, kind: 'card_dump', title: `${pick(r, ['Fresh', 'HQ', 'Verified'])} ${pick(r, ['CVV', 'dumps', 'fullz'])} update - ${pick(r, ['US', 'EU', 'WORLD'])} - ${n * int(r, 40, 300)} cards`,
      content: `New batch uploaded to the shop. Valid rate 85%+. Sample cards:\n${pans.slice(0, 6).map((p, i) => `${p} ${cards[i].expiry} ${cards[i].hasCvv ? 'CVV' : 'no CVV'}`).join('\n')}\n${c.target ? `Issuer: ${ORG.name}, SWIFT ${ORG.swift}. ` : ''}Refund policy 24h.`,
      author: c.actor, publishedAt: c.ts.toISOString(), url: `${c.source.url ?? 'http://shop.example'}/batch/${hex(r, 8)}`, metadata: { price: int(r, 4, 45) }, cards,
    };
  },
  market_listing(c) {
    const { rng: r } = c;
    const what = pick(r, ['Fresh bank logins with balance', 'Verified exchange accounts KYC', 'Streaming accounts 10k', 'Gift card balances', 'Phishing kit - bank themed', 'SMS OTP bypass service']);
    return {
      externalId: `ml-${c.seq}-${hex(r, 6)}`, kind: 'market_listing', title: `${what} - ${priceFmt(int(r, 5, 900))}`,
      content: `${what}. Vendor rating ${(int(r, 40, 50) / 10).toFixed(1)}/5, escrow available. ${c.target ? `Includes ${ORG.brands[1]} and ${ORG.name} themed templates.` : ''}`,
      author: c.actor, publishedAt: c.ts.toISOString(), url: `${c.source.url ?? 'http://market.example'}/item/${hex(r, 8)}`, metadata: { price: int(r, 5, 900) },
    };
  },
  ransomware_post(c) {
    const { rng: r } = c;
    const tp = pick(r, THIRD_PARTIES);
    const group = pick(r, RANSOM_GROUPS);
    const suffix = chance(r, 0.5) ? '' : ` ${pick(r, ['Group', 'Inc', 'Ltd', 'GmbH', 'SA', 'LLC'])}`;
    const victim = c.target ? ORG.name : `${tp.name.replace(/ (Group|Inc|Ltd|GmbH|SA|LLC)$/, '')}${suffix}${chance(r, 0.6) ? '' : ' ' + int(r, 1, 99)}`;
    const domain = c.target ? ORG.domains[0] : tp.domain;
    const size = `${int(r, 2, 900)} ${pick(r, ['GB', 'GB', 'TB'])}`;
    return {
      externalId: `rw-${c.seq}-${hex(r, 6)}`, kind: 'ransomware_post', title: `${victim} listed by ${group}`,
      content: `${victim} (${domain}) added to the ${group} leak site. ${tp.sector} organisation in ${c.target ? 'US' : tp.country}. Claimed data: ${size}. Countdown to publication: ${int(r, 2, 10)} days.`,
      author: group, url: `http://${group}-leaks.example/post/${hex(r, 6)}`, publishedAt: c.ts.toISOString(),
      metadata: { group, size },
      ransomware: { group, victim, domain, country: c.target ? 'US' : tp.country, sector: c.target ? 'Financial Services' : tp.sector, attackDate: new Date(c.ts.getTime() - int(r, 3, 20) * 86400000).toISOString(), description: `${victim} provides ${c.target ? 'retail and commercial banking' : tp.sector.toLowerCase()} services.`, dataSize: size, claimUrl: `http://${group}-leaks.example/post/${hex(r, 6)}` },
    };
  },
  breach_db(c) {
    const { rng: r } = c;
    const tp = pick(r, THIRD_PARTIES);
    return { externalId: `br-${c.seq}-${hex(r, 6)}`, kind: 'breach_db', title: `${tp.name} breach: ${int(r, 5, 900) * 1000} accounts exposed`, content: `Breach of ${tp.domain}. Exposed: emails, password hashes, IP addresses.`, publishedAt: c.ts.toISOString(), metadata: {}, extraIndicators: [{ type: 'domain', value: tp.domain }] };
  },
  news(c) {
    const { rng: r } = c;
    const headlines = [
      'New stealer variant targets browser extensions and password managers', 'Access broker activity on forums surges against financial institutions',
      'Law enforcement takes down card shop infrastructure', 'Ransomware affiliates recruiting insiders via Telegram', 'Infostealer logs increasingly feature session cookies for MFA bypass',
      'Underground market offers AI-generated phishing kits', 'Combolist volumes double as credential stuffing resurges', 'Hacktivist DDoS campaign targets European banks',
      'Researchers map Telegram-based cybercrime economy', 'Leaked builder for popular stealer circulates on forums',
    ];
    const h = pick(r, headlines);
    return { externalId: `news-${c.seq}-${hex(r, 6)}`, kind: 'news', title: h, content: `${h}. Analysts note continued professionalisation of the underground economy. ${c.target ? `Financial brands such as ${ORG.name} are cited among likely targets.` : ''}`, author: 'Dark Web Daily', publishedAt: c.ts.toISOString(), url: `https://darkwebdaily.example/${hex(r, 8)}`, metadata: {} };
  },
  forum_post(c) {
    const { rng: r } = c;
    const targeted = [
      `Anyone worked with ${ORG.name}? Looking for insider contacts at the fraud team, paying well.`,
      `${ORG.brands[1]} API seems to leak account info through an old endpoint, anyone tested it?`,
      `Spear-phishing target list: ${pick(r, ORG.vips).name}, ${ORG.name}. Need OSINT and personal email.`,
      `Looking for ${ORG.product} APK reverse engineers, hardcoded keys suspected.`,
      `Found open SSO login at ${ORG.domains[0].replace('.', '[.]')}, northwind sso still has default MFA enrolment window.`,
      `Scan results: exposed service at ${`203.0.113.${int(r, 2, 250)}`}, banner suggests unpatched gateway.`,
    ];
    const generic = [
      'Looking for reliable crypter, budget 500', 'Which VPN do you use for ops?', 'Vendor review: cloud logs seller', 'How to cash out from compromised neobank accounts?',
      'Looking for RDP brokers with domain admin on healthcare orgs', 'Is the new EDR bypass publicly working?', 'Recommendations for bulletproof hosting', 'Selling aged email accounts',
    ];
    const text = c.target ? pick(r, targeted) : pick(r, generic);
    return { externalId: `fp-${c.seq}-${hex(r, 6)}`, kind: 'forum_post', title: text.length > 90 ? text.slice(0, 89) + '…' : text, content: text, author: c.actor, publishedAt: c.ts.toISOString(), url: `${c.source.url ?? 'http://forum.example'}/thread/${hex(r, 8)}`, metadata: { replies: int(r, 0, 60) } };
  },
  chatter(c) {
    const { rng: r } = c;
    const targeted = [
      `anyone got fresh logs for ${ORG.brands[2]} / ${ORG.domains[1]} users? paying`, `${ORG.name} just pushed a new app update, hooking the ${ORG.product} flow`, `who has northwind vpn creds?? urgent`,
      `${pick(r, ORG.vips).name} on ${pick(r, ORG.brands)} board - leaked phone ${pick(r, ORG.vips).phone}`, `testing ${ORG.brands[1]} refund abuse, working on EU cards`, `NWF Pay card BIN ${pick(r, ORG.bins)} cashing out well this week`,
    ];
    const generic = ['selling logs dm', 'new combo dropping tonight', 'any good checker for amazon?', 'ddos for hire, 2h trial free', 'looking for developer for panel', 'who runs this channel?', 'fresh cc bins 4532 4916 ready', 'reminder: no scam, escrow only', 'free samples in pinned', 'mixer recommendations?'];
    const text = c.target ? pick(r, targeted) : pick(r, generic);
    return { externalId: `msg-${c.seq}-${hex(r, 6)}`, kind: 'chatter', title: text.length > 90 ? text.slice(0, 89) + '…' : text, content: text, author: c.actor, publishedAt: c.ts.toISOString(), url: `${c.source.url ?? 'http://chat.example'}/m/${hex(r, 8)}`, metadata: {} };
  },
};

export function generateItem(rng: Rng, source: SourceRow, ts: Date, seq: number, targetRate: number, actors: string[]): RawItem {
  const kind = pickKind(rng, source.type);
  const targetable: ItemKind[] = ['stealer_log', 'credential_leak', 'combolist', 'access_sale', 'data_leak', 'pii_leak', 'source_code', 'paste', 'card_dump', 'market_listing', 'forum_post', 'chatter', 'ransomware_post', 'news'];
  const target = targetable.includes(kind) && rng() < (kind === 'ransomware_post' ? targetRate / 12 : kind === 'chatter' || kind === 'forum_post' ? targetRate : kind === 'news' ? targetRate / 3 : targetRate);
  const noActor = source.type === 'ransomware_leak' || source.type === 'news' || kind === 'paste';
  const actor = noActor ? undefined : actors[Math.floor(rng() * actors.length)];
  return TEMPLATES[kind]({ rng, source, ts, target, actor, seq });
}

export const TEMPLATE_KINDS = Object.keys(TEMPLATES) as ItemKind[];
export function generateOfKind(kind: ItemKind, rng: Rng, source: SourceRow, ts: Date, seq: number, target: boolean, actor?: string): RawItem {
  return TEMPLATES[kind]({ rng, source, ts, target, actor, seq });
}
