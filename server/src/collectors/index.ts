import type { Collector } from './types.js';
import { demo } from './demo.js';
import { ransomwareLive } from './ransomwareLive.js';
import { hibp } from './hibp.js';
import { telegramPublic } from './telegram.js';
import { torCrawler } from './tor.js';
import { irc } from './irc.js';
import { discordBot } from './discord.js';
import { rss } from './rss.js';
import { ingestPush } from './ingestPush.js';

export const COLLECTORS: Record<string, Collector> = Object.fromEntries(
  [demo, ransomwareLive, hibp, telegramPublic, torCrawler, irc, discordBot, rss, ingestPush].map((c) => [c.id, c]),
);

export function getCollector(id: string): Collector | undefined {
  return COLLECTORS[id];
}

export const SECRET_CONFIG_KEYS = new Set(
  Object.values(COLLECTORS).flatMap((c) => c.fields.filter((f) => f.secret).map((f) => f.key)),
);
