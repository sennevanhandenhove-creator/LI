export type ItemKind =
  | 'forum_post'
  | 'market_listing'
  | 'access_sale'
  | 'stealer_log'
  | 'credential_leak'
  | 'combolist'
  | 'breach_db'
  | 'data_leak'
  | 'source_code'
  | 'pii_leak'
  | 'paste'
  | 'card_dump'
  | 'ransomware_post'
  | 'chatter'
  | 'news';

export const ITEM_KINDS: ItemKind[] = [
  'forum_post', 'market_listing', 'access_sale', 'stealer_log', 'credential_leak', 'combolist', 'breach_db',
  'data_leak', 'source_code', 'pii_leak', 'paste', 'card_dump', 'ransomware_post', 'chatter', 'news',
];

export type SourceType =
  | 'forum' | 'marketplace' | 'stealer_market' | 'telegram' | 'discord' | 'irc' | 'paste' | 'ransomware_leak'
  | 'news' | 'breach_db' | 'ingest' | 'other';

export interface CredentialIn {
  email?: string;
  username?: string;
  domain?: string;
  url?: string;
  password?: string;
  hasCookies?: boolean;
  cookieCount?: number;
  stealerFamily?: string;
  machineIp?: string;
  country?: string;
  os?: string;
  capturedAt?: string;
}

export interface CardIn {
  bin: string;
  last4: string;
  brand?: string;
  cardType?: string;
  issuer?: string;
  country?: string;
  expiry?: string;
  hasCvv?: boolean;
  price?: number;
}

export interface RansomIn {
  group: string;
  victim: string;
  domain?: string;
  country?: string;
  sector?: string;
  attackDate?: string;
  description?: string;
  dataSize?: string;
  claimUrl?: string;
  referenceUrl?: string;
}

export interface RawItem {
  externalId: string;
  kind: ItemKind;
  title: string;
  content?: string;
  author?: string;
  url?: string;
  publishedAt?: string;
  language?: string;
  metadata?: Record<string, unknown>;
  credentials?: CredentialIn[];
  cards?: CardIn[];
  ransomware?: RansomIn;
  extraIndicators?: { type: string; value: string }[];
}

export interface SourceRow {
  id: string;
  name: string;
  type: SourceType;
  connector: string;
  url: string | null;
  onion: number;
  enabled: number;
  config: string;
  interval_minutes: number;
  description: string | null;
  language: string | null;
  reliability: number;
  synthetic: number;
  last_run_at: string | null;
  last_status: string | null;
  last_error: string | null;
  item_count: number;
  created_at: string;
}

export type AssetType = 'domain' | 'keyword' | 'brand' | 'vip' | 'bin' | 'swift' | 'iban' | 'ip_range' | 'code_repo' | 'product';
export const ASSET_TYPES: AssetType[] = ['domain', 'keyword', 'brand', 'vip', 'bin', 'swift', 'iban', 'ip_range', 'code_repo', 'product'];

export interface AssetConfig {
  sourceTypes?: string[];
  sourceIds?: string[];
  excludes?: string[];
  regex?: boolean;
  aliases?: string[];
  emails?: string[];
  phones?: string[];
  sector?: string;
}

export interface AssetRow {
  id: string;
  type: AssetType;
  value: string;
  label: string | null;
  enabled: number;
  severity_boost: number;
  config: string;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type AlertCategory =
  | 'stealer_log' | 'credential_leak' | 'data_leak' | 'card_fraud' | 'ransomware' | 'access_sale' | 'vip_exposure' | 'brand_mention';

export const ALERT_CATEGORIES: AlertCategory[] = [
  'stealer_log', 'credential_leak', 'data_leak', 'card_fraud', 'ransomware', 'access_sale', 'vip_exposure', 'brand_mention',
];

export const ALERT_STATUSES = ['new', 'in_review', 'escalated', 'resolved', 'false_positive'] as const;
export type AlertStatus = (typeof ALERT_STATUSES)[number];

export interface Role {
  role: 'admin' | 'analyst' | 'viewer';
}
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'analyst' | 'viewer';
  via: 'session' | 'api_key';
}
