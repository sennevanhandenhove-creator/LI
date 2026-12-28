import { describe, expect, it } from 'vitest';
import { extractIndicators, ibanValid, luhn, redactSensitive, refang, ssnToken } from '../indicators.js';

describe('indicator extraction', () => {
  it('extracts emails, domains, IPs, hashes and urls', () => {
    const text = 'Contact admin@Corp.example from 203.0.113.7, see https://files.corp.example/a.zip md5 d41d8cd98f00b204e9800998ecf8427e and sha256 ' + 'a'.repeat(63) + 'b';
    const ind = extractIndicators(text);
    const has = (type: string, value: string) => ind.some((i) => i.type === type && i.value === value);
    expect(has('email', 'admin@corp.example')).toBe(true);
    expect(has('domain', 'corp.example')).toBe(true);
    expect(has('domain', 'files.corp.example')).toBe(true);
    expect(has('ip', '203.0.113.7')).toBe(true);
    expect(has('md5', 'd41d8cd98f00b204e9800998ecf8427e')).toBe(true);
    expect(ind.some((i) => i.type === 'sha256')).toBe(true);
    expect(ind.some((i) => i.type === 'url')).toBe(true);
  });

  it('ignores file names that look like domains', () => {
    const ind = extractIndicators('run payload.exe and config.json then read.md');
    expect(ind.filter((i) => i.type === 'domain')).toHaveLength(0);
  });

  it('refangs defanged indicators', () => {
    expect(refang('hxxps://evil[.]example/login and user[@]bad[.]example')).toBe('https://evil.example/login and user@bad.example');
    expect(extractIndicators('user[@]bad[.]example').some((i) => i.type === 'email' && i.value === 'user@bad.example')).toBe(true);
  });

  it('validates Luhn card numbers and only reports valid PANs as BIN', () => {
    expect(luhn('4111111111111111')).toBe(true);
    expect(luhn('4111111111111112')).toBe(false);
    const ind = extractIndicators('card 4111 1111 1111 1111 and junk 4111111111111112');
    expect(ind.filter((i) => i.type === 'bin').map((i) => i.value)).toEqual(['411111']);
    expect(ind.find((i) => i.type === 'pan')!.value).toBe('411111******1111');
  });

  it('validates IBANs with mod-97', () => {
    expect(ibanValid('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(ibanValid('GB82 WEST 1234 5698 7654 33')).toBe(false);
    expect(extractIndicators('pay to GB82 WEST 1234 5698 7654 32 now').some((i) => i.type === 'iban' && i.value === 'GB82WEST12345698765432')).toBe(true);
  });

  it('detects SWIFT codes only in context and hashes SSNs', () => {
    expect(extractIndicators('SWIFT: NWFIUS33 wire').some((i) => i.type === 'swift' && i.value === 'NWFIUS33')).toBe(true);
    expect(extractIndicators('the word ABSOLUTE is not swift').some((i) => i.type === 'swift')).toBe(false);
    const ssn = extractIndicators('SSN 078-05-1120').find((i) => i.type === 'ssn')!;
    expect(ssn.value).toBe(ssnToken('078-05-1120'));
    expect(ssn.value).not.toContain('1120');
  });

  it('redacts PANs and SSNs before storage', () => {
    const out = redactSensitive('4111111111111111 exp 12/29, ssn 078-05-1120, order 1234567890123');
    expect(out).toContain('411111******1111');
    expect(out).toContain('***-**-1120');
    expect(out).toContain('1234567890123');
    expect(out).not.toContain('4111111111111111');
  });
});
