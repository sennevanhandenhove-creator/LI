import crypto from 'node:crypto';
import dgram from 'node:dgram';
import net from 'node:net';
import nodemailer from 'nodemailer';

export interface NotificationPayload {
  kind: 'alert' | 'report' | 'test';
  title: string;
  text: string;
  severity?: string;
  category?: string;
  url?: string;
  at: string;
  alert?: Record<string, unknown>;
  fields?: { label: string; value: string }[];
}

export interface ChannelField {
  key: string;
  label: string;
  type: 'text' | 'password' | 'number' | 'select' | 'boolean' | 'textarea';
  placeholder?: string;
  required?: boolean;
  secret?: boolean;
  options?: string[];
  help?: string;
}

export interface ChannelTypeDef {
  type: string;
  label: string;
  description: string;
  fields: ChannelField[];
}

export const CHANNEL_TYPES: ChannelTypeDef[] = [
  {
    type: 'slack', label: 'Slack', description: 'Post alerts to a channel using an incoming webhook.',
    fields: [{ key: 'webhookUrl', label: 'Incoming webhook URL', type: 'password', secret: true, required: true, placeholder: 'https://hooks.slack.com/services/...' }],
  },
  {
    type: 'teams', label: 'Microsoft Teams', description: 'Send adaptive message cards through a Teams webhook.',
    fields: [{ key: 'webhookUrl', label: 'Webhook URL', type: 'password', secret: true, required: true }],
  },
  {
    type: 'discord', label: 'Discord', description: 'Post embeds to a Discord channel webhook.',
    fields: [{ key: 'webhookUrl', label: 'Webhook URL', type: 'password', secret: true, required: true }],
  },
  {
    type: 'email', label: 'Email (SMTP)', description: 'Email digests and alerts. Without an SMTP host messages are captured locally.',
    fields: [
      { key: 'to', label: 'Recipients (comma separated)', type: 'text', required: true, placeholder: 'soc@example.com' },
      { key: 'from', label: 'From address', type: 'text', placeholder: 'umbra@example.com' },
      { key: 'smtpHost', label: 'SMTP host', type: 'text', placeholder: 'smtp.example.com' },
      { key: 'smtpPort', label: 'SMTP port', type: 'number', placeholder: '587' },
      { key: 'smtpUser', label: 'SMTP user', type: 'text' },
      { key: 'smtpPass', label: 'SMTP password', type: 'password', secret: true },
      { key: 'secure', label: 'Use TLS (implicit)', type: 'boolean' },
    ],
  },
  {
    type: 'webhook', label: 'Generic webhook', description: 'JSON POST with an HMAC-SHA256 signature header (X-Umbra-Signature).',
    fields: [
      { key: 'url', label: 'Endpoint URL', type: 'text', required: true, placeholder: 'https://example.com/hooks/umbra' },
      { key: 'secret', label: 'Signing secret', type: 'password', secret: true },
    ],
  },
  {
    type: 'splunk_hec', label: 'Splunk HEC', description: 'Forward alerts to a Splunk HTTP Event Collector (SIEM).',
    fields: [
      { key: 'url', label: 'HEC URL', type: 'text', required: true, placeholder: 'https://splunk:8088/services/collector/event' },
      { key: 'token', label: 'HEC token', type: 'password', secret: true, required: true },
      { key: 'index', label: 'Index', type: 'text', placeholder: 'main' },
      { key: 'sourcetype', label: 'Sourcetype', type: 'text', placeholder: 'umbra:alert' },
    ],
  },
  {
    type: 'syslog', label: 'Syslog / CEF', description: 'Send CEF-formatted events to any SIEM via syslog (UDP or TCP).',
    fields: [
      { key: 'host', label: 'Host', type: 'text', required: true },
      { key: 'port', label: 'Port', type: 'number', placeholder: '514' },
      { key: 'protocol', label: 'Protocol', type: 'select', options: ['udp', 'tcp'] },
    ],
  },
];

export const SECRET_KEYS = new Set(CHANNEL_TYPES.flatMap((t) => t.fields.filter((f) => f.secret).map((f) => f.key)));

const SEV_COLOR: Record<string, string> = { critical: '#e5484d', high: '#f76b15', medium: '#f5d90a', low: '#3e9bff', info: '#8b8d98' };

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}, fetchImpl: typeof fetch = fetch): Promise<string> {
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'user-agent': 'umbra-dwm/0.1', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const text = (await res.text()).slice(0, 300);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
  return `HTTP ${res.status}${text ? ` ${text}` : ''}`;
}

export function cefEscape(s: string, header = false) {
  return String(s).replace(/\\/g, '\\\\').replace(header ? /\|/g : /=/g, header ? '\\|' : '\\=').replace(/\r?\n/g, ' ');
}

export function toCef(p: NotificationPayload): string {
  const sevNum: Record<string, number> = { info: 1, low: 3, medium: 5, high: 8, critical: 10 };
  const ext = [`cat=${cefEscape(p.category ?? p.kind)}`, `msg=${cefEscape(p.text.slice(0, 500))}`, `rt=${Date.parse(p.at)}`];
  if (p.url) ext.push(`request=${cefEscape(p.url)}`);
  return `CEF:0|Umbra|DarkWebMonitoring|0.1|${cefEscape(p.category ?? p.kind, true)}|${cefEscape(p.title, true)}|${sevNum[p.severity ?? 'info'] ?? 1}|${ext.join(' ')}`;
}

export async function send(type: string, config: Record<string, any>, p: NotificationPayload, fetchImpl: typeof fetch = fetch): Promise<string> {
  const color = SEV_COLOR[p.severity ?? 'info'] ?? '#8b8d98';
  switch (type) {
    case 'slack':
      return postJson(config.webhookUrl, {
        text: `[${(p.severity ?? p.kind).toUpperCase()}] ${p.title}`,
        attachments: [{ color, text: p.text, fields: (p.fields ?? []).map((f) => ({ title: f.label, value: f.value, short: true })), footer: 'Umbra Dark Web Monitoring', ts: Math.floor(Date.parse(p.at) / 1000) }],
      }, {}, fetchImpl);
    case 'teams':
      return postJson(config.webhookUrl, {
        '@type': 'MessageCard', '@context': 'https://schema.org/extensions', themeColor: color.slice(1), summary: p.title, title: p.title, text: p.text,
        sections: [{ facts: (p.fields ?? []).map((f) => ({ name: f.label, value: f.value })) }],
        potentialAction: p.url ? [{ '@type': 'OpenUri', name: 'Open in Umbra', targets: [{ os: 'default', uri: p.url }] }] : [],
      }, {}, fetchImpl);
    case 'discord':
      return postJson(config.webhookUrl, {
        username: 'Umbra DWM',
        embeds: [{ title: p.title.slice(0, 250), description: p.text.slice(0, 2000), color: parseInt(color.slice(1), 16), url: p.url, fields: (p.fields ?? []).slice(0, 8).map((f) => ({ name: f.label, value: f.value || '-', inline: true })), timestamp: p.at }],
      }, {}, fetchImpl);
    case 'webhook': {
      const body = JSON.stringify(p);
      const headers: Record<string, string> = { 'x-umbra-event': p.kind };
      if (config.secret) headers['x-umbra-signature'] = 'sha256=' + crypto.createHmac('sha256', String(config.secret)).update(body).digest('hex');
      return postJson(config.url, body, headers, fetchImpl);
    }
    case 'splunk_hec':
      return postJson(config.url, { time: Date.parse(p.at) / 1000, host: 'umbra', source: 'umbra', sourcetype: config.sourcetype || 'umbra:alert', index: config.index || undefined, event: p }, { authorization: `Splunk ${config.token}` }, fetchImpl);
    case 'email': {
      const transport = config.smtpHost
        ? nodemailer.createTransport({ host: config.smtpHost, port: Number(config.smtpPort ?? 587), secure: !!config.secure, auth: config.smtpUser ? { user: config.smtpUser, pass: config.smtpPass } : undefined })
        : nodemailer.createTransport({ jsonTransport: true });
      const html = `<div style="font-family:sans-serif"><h2 style="margin:0 0 8px">${esc(p.title)}</h2><p>${esc(p.text)}</p><table>${(p.fields ?? []).map((f) => `<tr><td style="padding:2px 12px 2px 0;color:#666">${esc(f.label)}</td><td>${esc(f.value)}</td></tr>`).join('')}</table>${p.url ? `<p><a href="${esc(p.url)}">Open in Umbra</a></p>` : ''}</div>`;
      const info = await transport.sendMail({ from: config.from || 'umbra@localhost', to: String(config.to), subject: `[Umbra${p.severity ? ' ' + p.severity.toUpperCase() : ''}] ${p.title}`, text: `${p.text}\n\n${(p.fields ?? []).map((f) => `${f.label}: ${f.value}`).join('\n')}`, html });
      return config.smtpHost ? `Sent: ${info.messageId ?? 'ok'}` : 'SMTP not configured: message captured locally (no email left this host)';
    }
    case 'syslog': {
      const pri = 16 * 8 + (p.severity === 'critical' || p.severity === 'high' ? 3 : 5);
      const msg = `<${pri}>${new Date(p.at).toISOString()} umbra umbra: ${toCef(p)}`;
      const port = Number(config.port ?? 514);
      if (config.protocol === 'tcp') {
        await new Promise<void>((resolve, reject) => {
          const sock = net.createConnection({ host: config.host, port, timeout: 5000 }, () => sock.end(msg + '\n', () => resolve()));
          sock.on('error', reject);
          sock.on('timeout', () => { sock.destroy(); reject(new Error('syslog tcp timeout')); });
        });
      } else {
        await new Promise<void>((resolve, reject) => {
          const sock = dgram.createSocket('udp4');
          sock.send(msg, port, config.host, (err) => { sock.close(); err ? reject(err) : resolve(); });
        });
      }
      return `Sent ${msg.length} bytes via ${config.protocol ?? 'udp'}`;
    }
    default:
      throw new Error(`Unknown channel type ${type}`);
  }
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
