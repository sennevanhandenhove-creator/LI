import type { Collector } from './types.js';
import type { RawItem } from '../types.js';
import { classifyKind, shortTitle } from './helpers.js';

export const discordBot: Collector = {
  id: 'discord_bot',
  label: 'Discord server (bot)',
  description: 'Reads recent messages from channels of servers where an operator-owned Discord bot has been legitimately invited (Message Content intent required).',
  lawful: 'Uses the official Discord API with a bot you own; cannot join servers on its own and never uses user tokens.',
  sourceTypes: ['discord'],
  fields: [
    { key: 'botToken', label: 'Bot token', type: 'password', secret: true, required: true },
    { key: 'channelIds', label: 'Channel IDs (comma separated)', type: 'text', required: true },
    { key: 'limit', label: 'Messages per channel per run', type: 'number', placeholder: '50' },
    { key: 'baseUrl', label: 'API base URL', type: 'text', placeholder: 'https://discord.com/api/v10' },
  ],
  defaults: { limit: 50, baseUrl: 'https://discord.com/api/v10' },
  async collect(_source, config, ctx) {
    const token = String(config.botToken ?? '').trim();
    const ids = String(config.channelIds ?? '').split(',').map((s) => s.trim()).filter((s) => /^\d{5,25}$/.test(s));
    if (!token || !ids.length) throw new Error('botToken and numeric channelIds are required');
    const base = String(config.baseUrl || 'https://discord.com/api/v10').replace(/\/$/, '');
    const headers = { authorization: `Bot ${token}`, 'user-agent': 'umbra-dwm/0.1 (monitoring)' };
    const out: RawItem[] = [];
    for (const ch of ids) {
      const info = await ctx.fetch(`${base}/channels/${ch}`, { headers, signal: AbortSignal.timeout(20_000) });
      if (!info.ok) throw new Error(`Discord channel ${ch}: HTTP ${info.status}`);
      const chan = (await info.json()) as any;
      const res = await ctx.fetch(`${base}/channels/${ch}/messages?limit=${Math.min(Number(config.limit ?? 50), 100)}`, { headers, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`Discord messages ${ch}: HTTP ${res.status}`);
      for (const m of (await res.json()) as any[]) {
        const text = String(m.content ?? '').trim();
        if (!text) continue;
        out.push({
          externalId: String(m.id),
          kind: classifyKind(text),
          title: shortTitle(text),
          content: text,
          author: m.author?.username,
          url: `https://discord.com/channels/${chan.guild_id ?? '@me'}/${ch}/${m.id}`,
          publishedAt: new Date(m.timestamp).toISOString(),
          metadata: { channel: chan.name, guildId: chan.guild_id, attachments: (m.attachments ?? []).length },
        });
      }
    }
    return out;
  },
};
