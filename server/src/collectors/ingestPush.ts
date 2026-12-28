import type { Collector } from './types.js';

export const ingestPush: Collector = {
  id: 'ingest',
  label: 'Push ingest API',
  description: 'Passive source: partners, bridges (IRC/Discord relays) or analysts push items to POST /api/v1/ingest with an API key.',
  lawful: 'Depends on the pushing party.',
  sourceTypes: ['forum', 'marketplace', 'stealer_market', 'telegram', 'discord', 'irc', 'paste', 'news', 'other', 'ingest'],
  fields: [],
  defaults: {},
  async collect() {
    return [];
  },
};
