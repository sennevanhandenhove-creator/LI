import type { ItemKind } from '../types.js';

export function classifyKind(text: string): ItemKind {
  const t = text.toLowerCase();
  if (/\b(access|rdp|vpn|citrix|webshell|domain admin)\b.*\b(sell|sale|selling|\$|price|btc)\b|\b(selling|sale)\b.*\b(access|rdp|vpn|shell)\b/.test(t)) return 'access_sale';
  if (/\b(stealer|redline|raccoon|lumma|vidar|logs?\b.*cloud|cloud of logs)\b/.test(t)) return 'stealer_log';
  if (/\b(combo ?list|combolist|combo)\b/.test(t)) return 'combolist';
  if (/\b(cvv|fullz|dumps?\b.*track|cc dump|carding|bin list)\b/.test(t)) return 'card_dump';
  if (/\b(source ?code|git repo|repository leak)\b/.test(t)) return 'source_code';
  if (/\b(database|db dump|sql dump|breach|leaked? data|data leak|records)\b/.test(t)) return 'data_leak';
  if (/\b(pastebin|paste)\b/.test(t)) return 'paste';
  return 'chatter';
}

export function htmlToText(s: string): string {
  return s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
}

export function shortTitle(text: string, max = 110): string {
  const first = text.replace(/\s+/g, ' ').trim();
  return first.length > max ? first.slice(0, max - 1) + '…' : first;
}
