import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';
import type { Collector } from './types.js';
import type { RawItem } from '../types.js';
import { classifyKind, shortTitle } from './helpers.js';

export function listenIrc(opts: {
  host: string; port: number; tls: boolean; nick: string; channels: string[]; seconds: number; password?: string; max?: number;
}): Promise<RawItem[]> {
  return new Promise((resolve, reject) => {
    const items: RawItem[] = [];
    const sock: net.Socket = opts.tls
      ? tls.connect({ host: opts.host, port: opts.port, servername: opts.host })
      : net.createConnection({ host: opts.host, port: opts.port });
    let buf = '';
    let joined = false;
    let finished = false;
    const write = (l: string) => sock.write(l + '\r\n');
    const finish = (err?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { write('QUIT :bye'); } catch { /* ignore */ }
      sock.destroy();
      if (err && !items.length) reject(err);
      else resolve(items);
    };
    const timer = setTimeout(() => finish(), opts.seconds * 1000);
    sock.setEncoding('utf8');
    sock.on('connect', () => init());
    sock.on('secureConnect', () => init());
    let started = false;
    function init() {
      if (started) return;
      started = true;
      if (opts.password) write(`PASS ${opts.password}`);
      write(`NICK ${opts.nick}`);
      write(`USER ${opts.nick} 0 * :umbra monitor`);
    }
    sock.on('data', (d: string) => {
      buf += d;
      let idx: number;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).replace(/\r$/, '');
        buf = buf.slice(idx + 1);
        if (line.startsWith('PING')) write('PONG' + line.slice(4));
        const m = /^:([^!\s]+)(?:![^\s]*)? (\w+) ([^\s]+) :(.*)$/.exec(line);
        if (/ 001 /.test(line) && !joined) {
          joined = true;
          for (const c of opts.channels) write(`JOIN ${c}`);
        }
        if (m && m[2] === 'PRIVMSG' && m[3].startsWith('#')) {
          const [, nick, , channel, text] = m;
          if (text.length < 8 || items.length >= (opts.max ?? 500)) continue;
          const now = new Date();
          items.push({
            externalId: `${channel}:${crypto.createHash('sha1').update(`${nick}|${text}`).digest('hex').slice(0, 14)}`,
            kind: classifyKind(text),
            title: shortTitle(text),
            content: text,
            author: nick,
            url: `irc://${opts.host}/${channel.slice(1)}`,
            publishedAt: now.toISOString(),
            metadata: { channel, network: opts.host },
          });
        }
      }
    });
    sock.on('error', (e) => finish(e));
    sock.on('close', () => finish());
  });
}

export const irc: Collector = {
  id: 'irc',
  label: 'IRC channels',
  description: 'Passively listens on public IRC channels for a time window each run and indexes messages.',
  lawful: 'Passive listen on public channels only; never posts messages.',
  sourceTypes: ['irc'],
  fields: [
    { key: 'server', label: 'Server', type: 'text', required: true, placeholder: 'irc.example.net' },
    { key: 'port', label: 'Port', type: 'number', placeholder: '6697' },
    { key: 'tls', label: 'Use TLS', type: 'boolean' },
    { key: 'channels', label: 'Channels (comma separated)', type: 'text', required: true, placeholder: '#channel' },
    { key: 'nick', label: 'Nickname', type: 'text', placeholder: 'umbra-monitor' },
    { key: 'listenSeconds', label: 'Listen window (seconds)', type: 'number', placeholder: '60' },
  ],
  defaults: { port: 6697, tls: true, nick: 'umbra-monitor', listenSeconds: 60 },
  async collect(_source, config) {
    const channels = String(config.channels ?? '').split(',').map((c) => c.trim()).filter((c) => /^#[^\s,]+$/.test(c));
    if (!config.server || !channels.length) throw new Error('server and at least one #channel are required');
    return listenIrc({
      host: String(config.server), port: Number(config.port ?? 6697), tls: config.tls !== false && config.tls !== 'false',
      nick: String(config.nick || 'umbra-monitor').replace(/[^A-Za-z0-9_\-[\]]/g, '').slice(0, 30) || 'umbra-monitor',
      channels, seconds: Math.min(Number(config.listenSeconds ?? 60), 600),
    });
  },
};
