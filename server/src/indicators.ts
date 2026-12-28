import crypto from 'node:crypto';

export interface Indicator {
  type: 'email' | 'domain' | 'ip' | 'url' | 'onion' | 'md5' | 'sha1' | 'sha256' | 'btc' | 'bin' | 'pan' | 'iban' | 'swift' | 'ssn';
  value: string;
}

const COMMON_TLDS = new Set(
  ('com net org info biz io co us uk de fr ru cn jp in br it es nl se no fi pl ua tr ir kr au ca ch at be cz dk gr hu il mx pt ro sg za ' +
    'xyz top site online shop app dev cloud tech example test local bank finance fin pro store live link click club vip me tv cc to ' +
    'ae sa eg ng ke ar cl pe vn th id my ph tw hk nz ie lt lv ee sk si hr rs bg by kz ge am az onion')
    .split(' '),
);

export function luhn(num: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let n = num.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

export function ibanValid(raw: string): boolean {
  const iban = raw.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false;
  const rearr = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (const ch of rearr) {
    const v = ch >= 'A' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of v) rem = (rem * 10 + (d.charCodeAt(0) - 48)) % 97;
  }
  return rem === 1;
}

export function cardBrand(pan: string): string {
  if (/^4/.test(pan)) return 'Visa';
  if (/^(5[1-5]|2(2[2-9][1-9]|2[3-9]|[3-6]|7[01]|720))/.test(pan)) return 'Mastercard';
  if (/^3[47]/.test(pan)) return 'American Express';
  if (/^(6011|65|64[4-9])/.test(pan)) return 'Discover';
  if (/^35(2[89]|[3-8])/.test(pan)) return 'JCB';
  if (/^62/.test(pan)) return 'UnionPay';
  return 'Unknown';
}

export function normalizeDomain(d: string): string {
  return d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/[/:?#].*$/, '').replace(/\.$/, '');
}

export function hostOf(url: string): string | null {
  try {
    return normalizeDomain(new URL(url.includes('://') ? url : `http://${url}`).hostname);
  } catch {
    return null;
  }
}

const SSN_RE = /\b(?!000|666|9\d\d)(\d{3})-(?!00)(\d{2})-(?!0000)(\d{4})\b/g;
export interface PanSpan {
  start: number;
  end: number;
  digits: string;
}

export function findPans(text: string): PanSpan[] {
  const out: PanSpan[] = [];
  for (const run of text.matchAll(/\d+(?:[ -]\d+)*/g)) {
    const groups: { start: number; end: number; digits: string }[] = [];
    for (const g of run[0].matchAll(/\d+/g)) groups.push({ start: run.index! + g.index!, end: run.index! + g.index! + g[0].length, digits: g[0] });
    let i = 0;
    while (i < groups.length) {
      let acc = '';
      let found = -1;
      for (let j = i; j < groups.length; j++) {
        acc += groups[j].digits;
        if (acc.length > 19) break;
        if (acc.length >= 13 && luhn(acc)) {
          found = j;
          break;
        }
      }
      if (found >= 0) {
        out.push({ start: groups[i].start, end: groups[found].end, digits: groups.slice(i, found + 1).map((g) => g.digits).join('') });
        i = found + 1;
      } else i++;
    }
  }
  return out;
}

export function redactSensitive(text: string): string {
  let out = '';
  let last = 0;
  for (const p of findPans(text)) {
    out += text.slice(last, p.start) + p.digits.slice(0, 6) + '*'.repeat(p.digits.length - 10) + p.digits.slice(-4);
    last = p.end;
  }
  out += text.slice(last);
  return out.replace(SSN_RE, (_m, _a, _b, c) => `***-**-${c}`);
}

export function refang(text: string): string {
  return text
    .replace(/\[\.\]|\(\.\)|\{\.\}|\s\[dot\]\s|\[dot\]/gi, '.')
    .replace(/\[@\]|\(at\)|\[at\]/gi, '@')
    .replace(/\bhxxps?:\/\//gi, (m) => (m.toLowerCase().startsWith('hxxps') ? 'https://' : 'http://'))
    .replace(/\[:\]/g, ':');
}

export function extractIndicators(input: string): Indicator[] {
  const text = refang(input);
  const out = new Map<string, Indicator>();
  const add = (type: Indicator['type'], value: string) => {
    if (!value) return;
    out.set(`${type}:${value}`, { type, value });
  };

  for (const m of text.matchAll(/[A-Za-z0-9._%+-]{1,64}@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g)) {
    const email = m[0].toLowerCase();
    const dom = m[1].toLowerCase();
    if (COMMON_TLDS.has(dom.split('.').pop()!)) {
      add('email', email);
      add('domain', dom);
    }
  }
  for (const m of text.matchAll(/\b[a-z2-7]{16,56}\.onion\b/gi)) add('onion', m[0].toLowerCase());
  for (const m of text.matchAll(/https?:\/\/[^\s"'<>)\]]{4,300}/gi)) {
    add('url', m[0].replace(/[.,;]+$/, ''));
    const h = hostOf(m[0]);
    if (h) add(h.endsWith('.onion') ? 'onion' : 'domain', h);
  }
  for (const m of text.matchAll(/\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,24})\b/gi)) {
    const tld = m[1].toLowerCase();
    if (COMMON_TLDS.has(tld) && tld !== 'onion') add('domain', normalizeDomain(m[0]));
  }
  for (const m of text.matchAll(/\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g)) add('ip', m[0]);
  for (const m of text.matchAll(/\b[a-f0-9]{64}\b/gi)) if (/[a-f]/i.test(m[0])) add('sha256', m[0].toLowerCase());
  for (const m of text.matchAll(/\b[a-f0-9]{40}\b/gi)) if (/[a-f]/i.test(m[0])) add('sha1', m[0].toLowerCase());
  for (const m of text.matchAll(/\b[a-f0-9]{32}\b/gi)) if (/[a-f]/i.test(m[0])) add('md5', m[0].toLowerCase());
  for (const m of text.matchAll(/\b(?:bc1[a-z0-9]{25,60}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})\b/g)) add('btc', m[0]);
  for (const p of findPans(text)) {
    add('bin', p.digits.slice(0, 6));
    add('pan', p.digits.slice(0, 6) + '*'.repeat(p.digits.length - 10) + p.digits.slice(-4));
  }
  for (const m of text.matchAll(/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g)) {
    if (ibanValid(m[0])) add('iban', m[0].replace(/\s+/g, ''));
  }
  for (const m of text.matchAll(/\b(?:swift|bic)\b[^A-Za-z0-9]{0,6}([A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)\b/gi)) add('swift', m[1].toUpperCase());
  for (const m of text.matchAll(SSN_RE)) add('ssn', ssnToken(`${m[1]}-${m[2]}-${m[3]}`));
  return [...out.values()];
}

export function ssnToken(ssn: string): string {
  return 'sha256:' + crypto.createHash('sha256').update(ssn.replace(/\D/g, '')).digest('hex');
}
