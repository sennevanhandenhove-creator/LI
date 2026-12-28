import type { Db } from '../db.js';
import type { RawItem, SourceRow, SourceType } from '../types.js';
import type { ChannelField } from '../notify/senders.js';

export interface CollectorContext {
  db: Db;
  fetch: typeof fetch;
  now: () => Date;
}

export interface Collector {
  id: string;
  label: string;
  description: string;
  lawful: string;
  sourceTypes: SourceType[];
  fields: ChannelField[];
  defaults: Record<string, unknown>;
  collect(source: SourceRow, config: Record<string, any>, ctx: CollectorContext): Promise<RawItem[]>;
}
