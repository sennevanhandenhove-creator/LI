import type { Collector } from './types.js';
import type { RawItem } from '../types.js';
import { generateItem } from '../seed/generator.js';
import { mulberry32 } from '../util.js';

export const demo: Collector = {
  id: 'demo',
  label: 'Synthetic demo feed',
  description: 'Generates realistic but entirely synthetic underground activity (some of it targeting the demo organisation) so the whole product can be demonstrated offline.',
  lawful: 'Synthetic data only. No network access.',
  sourceTypes: ['forum', 'marketplace', 'stealer_market', 'telegram', 'discord', 'irc', 'paste', 'ransomware_leak', 'news', 'breach_db', 'other'],
  fields: [{ key: 'itemsPerRun', label: 'Max items per run', type: 'number', placeholder: '2' }, { key: 'targetRate', label: 'Fraction targeting the demo organisation (0-1)', type: 'number', placeholder: '0.3' }],
  defaults: { itemsPerRun: 2, targetRate: 0.3 },
  async collect(source, config, ctx) {
    const rng = mulberry32((ctx.now().getTime() ^ source.id.length * 7919) >>> 0);
    const n = Math.floor(rng() * (Number(config.itemsPerRun ?? 2) + 1));
    const actors = (ctx.db.prepare("SELECT handle FROM threat_actors WHERE synthetic = 1 AND kind != 'hacktivist' ORDER BY reputation DESC LIMIT 14").all() as { handle: string }[]).map((a) => a.handle);
    const out: RawItem[] = [];
    for (let i = 0; i < n; i++) {
      const ts = new Date(ctx.now().getTime() - Math.floor(rng() * 15 * 60_000));
      out.push(generateItem(rng, source, ts, ctx.now().getTime() + i, Number(config.targetRate ?? 0.3), actors.length ? actors : ['anonymous']));
    }
    return out;
  },
};
