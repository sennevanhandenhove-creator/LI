import type { Collector } from './types.js';
import type { RawItem } from '../types.js';

export const ransomwareLive: Collector = {
  id: 'ransomware_live',
  label: 'ransomware.live (leak-site victims)',
  description: 'Public aggregation of ransomware leak-site victim postings from the ransomware.live API. No access to leak sites or stolen data is performed.',
  lawful: 'Public API; respects the provider terms. Metadata about victim claims only.',
  sourceTypes: ['ransomware_leak'],
  fields: [
    { key: 'baseUrl', label: 'API base URL', type: 'text', placeholder: 'https://api.ransomware.live/v2' },
    { key: 'apiKey', label: 'API key (optional / Pro)', type: 'password', secret: true },
    { key: 'limit', label: 'Max items per run', type: 'number', placeholder: '100' },
  ],
  defaults: { baseUrl: 'https://api.ransomware.live/v2', limit: 100 },
  async collect(_source, config, ctx) {
    const base = String(config.baseUrl || 'https://api.ransomware.live/v2').replace(/\/$/, '');
    const res = await ctx.fetch(`${base}/recentvictims`, {
      headers: { accept: 'application/json', 'user-agent': 'umbra-dwm/0.1', ...(config.apiKey ? { 'X-API-KEY': String(config.apiKey) } : {}) },
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`ransomware.live responded HTTP ${res.status}`);
    const data = (await res.json()) as any[];
    if (!Array.isArray(data)) throw new Error('Unexpected ransomware.live response shape');
    const out: RawItem[] = [];
    for (const v of data.slice(0, Number(config.limit ?? 100))) {
      const group = String(v.group ?? v.group_name ?? 'unknown');
      const victim = String(v.victim ?? v.post_title ?? '').trim();
      if (!victim) continue;
      const discovered = String(v.discovered ?? v.published ?? new Date().toISOString());
      out.push({
        externalId: `${group}|${victim}|${discovered}`.slice(0, 250),
        kind: 'ransomware_post',
        title: `${victim} listed by ${group}`,
        content: [v.description, v.data_size ? `Claimed data size: ${v.data_size}` : '', v.country ? `Country: ${v.country}` : '', v.activity ? `Sector: ${v.activity}` : ''].filter(Boolean).join('\n'),
        author: group,
        url: v.url ? String(v.url) : undefined,
        publishedAt: new Date(discovered).toISOString(),
        metadata: { group, country: v.country, sector: v.activity, screenshot: v.screenshot, ransom: v.ransom },
        ransomware: {
          group, victim, domain: v.domain || undefined, country: v.country || undefined, sector: v.activity || undefined,
          attackDate: v.attackdate ? new Date(v.attackdate).toISOString() : undefined, description: v.description || undefined,
          dataSize: v.data_size || undefined, claimUrl: v.claim_url || undefined, referenceUrl: v.url || undefined,
        },
      });
    }
    return out;
  },
};
