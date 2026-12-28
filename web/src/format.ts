export function timeAgo(iso?: string | null): string {
  if (!iso) return 'never';
  const s = Math.floor((Date.now() - Date.parse(iso)) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtDateTime(iso?: string | null): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function fmtDate(iso?: string | null): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const pretty = (s?: string | null) => (s ?? '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
export const num = (n?: number | null) => (n ?? 0).toLocaleString('en-US');

export const SEV_COLOR: Record<string, string> = { critical: '#ff5c63', high: '#ff9340', medium: '#f5c542', low: '#4aa3ff', info: '#8b8fa3' };
export const CAT_COLOR: Record<string, string> = {
  stealer_log: '#9b87f5', credential_leak: '#5aa9ff', data_leak: '#ff8a5c', card_fraud: '#f06fb0', ransomware: '#ff5c63', access_sale: '#f5c542', vip_exposure: '#3ecf9a', brand_mention: '#8b8fa3',
};

export function defang(url?: string | null): string {
  return (url ?? '').replace(/^http/i, 'hxxp').replace(/\./g, '[.]');
}
