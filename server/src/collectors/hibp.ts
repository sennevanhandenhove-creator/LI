import type { Collector } from './types.js';
import type { RawItem } from '../types.js';
import { htmlToText } from './helpers.js';
import { sleep } from '../util.js';

export const hibp: Collector = {
  id: 'hibp',
  label: 'Have I Been Pwned (breaches)',
  description: 'Imports newly added public breaches from the HIBP catalog. With an API key it also queries breached accounts for your monitored domains.',
  lawful: 'Official HIBP API v3. Domain search requires a verified domain and API key purchased by the operator.',
  sourceTypes: ['breach_db'],
  fields: [
    { key: 'apiKey', label: 'HIBP API key (optional)', type: 'password', secret: true, help: 'Required only for breached-domain search.' },
    { key: 'domains', label: 'Verified domains for breached-domain search', type: 'text', placeholder: 'example.com, example.org' },
    { key: 'sinceDays', label: 'Import breaches added in the last N days', type: 'number', placeholder: '120' },
    { key: 'baseUrl', label: 'API base URL', type: 'text', placeholder: 'https://haveibeenpwned.com/api/v3' },
  ],
  defaults: { baseUrl: 'https://haveibeenpwned.com/api/v3', sinceDays: 120 },
  async collect(_source, config, ctx) {
    const base = String(config.baseUrl || 'https://haveibeenpwned.com/api/v3').replace(/\/$/, '');
    const headers: Record<string, string> = { 'user-agent': 'umbra-dwm/0.1', accept: 'application/json' };
    const out: RawItem[] = [];
    const res = await ctx.fetch(`${base}/breaches`, { headers, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HIBP responded HTTP ${res.status}`);
    const breaches = (await res.json()) as any[];
    const cutoff = ctx.now().getTime() - Number(config.sinceDays ?? 120) * 86_400_000;
    for (const b of breaches) {
      const added = Date.parse(b.AddedDate);
      if (!(added >= cutoff)) continue;
      const classes: string[] = b.DataClasses ?? [];
      out.push({
        externalId: `breach:${b.Name}:${b.AddedDate}`,
        kind: 'breach_db',
        title: `${b.Title} breach: ${Number(b.PwnCount).toLocaleString('en-US')} accounts exposed`,
        content: `${htmlToText(b.Description ?? '')}\nExposed data: ${classes.join(', ')}`,
        author: undefined,
        url: `https://haveibeenpwned.com/PwnedWebsites#${b.Name}`,
        publishedAt: new Date(b.AddedDate).toISOString(),
        metadata: { pwnCount: b.PwnCount, dataClasses: classes, breachDate: b.BreachDate, domain: b.Domain, verified: b.IsVerified, sensitive: b.IsSensitive },
        extraIndicators: b.Domain ? [{ type: 'domain', value: String(b.Domain).toLowerCase() }] : [],
      });
    }
    const apiKey = String(config.apiKey ?? '').trim();
    const domains = String(config.domains ?? '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
    if (apiKey) {
      for (const domain of domains) {
        const r = await ctx.fetch(`${base}/breacheddomain/${encodeURIComponent(domain)}`, { headers: { ...headers, 'hibp-api-key': apiKey }, signal: AbortSignal.timeout(30_000) });
        if (r.status === 404) continue;
        if (!r.ok) throw new Error(`HIBP breacheddomain ${domain} responded HTTP ${r.status}`);
        const map = (await r.json()) as Record<string, string[]>;
        const aliases = Object.keys(map);
        if (!aliases.length) continue;
        const byBreach = new Map<string, string[]>();
        for (const [alias, names] of Object.entries(map)) for (const n of names) byBreach.set(n, [...(byBreach.get(n) ?? []), alias]);
        for (const [name, list] of byBreach) {
          out.push({
            externalId: `hibp-domain:${domain}:${name}:${list.length}`,
            kind: 'credential_leak',
            title: `${list.length} ${domain} accounts found in ${name} breach`,
            content: `HIBP breached-domain search reports ${list.length} mailboxes at ${domain} in the ${name} breach.`,
            url: `https://haveibeenpwned.com/PwnedWebsites#${name}`,
            publishedAt: ctx.now().toISOString(),
            metadata: { breach: name, via: 'hibp-domain-search' },
            credentials: list.slice(0, 2000).map((alias) => ({ email: `${alias}@${domain}`, domain, stealerFamily: undefined })),
          });
        }
        await sleep(Number(config.delayMs ?? 1600));
      }
    }
    return out;
  },
};
