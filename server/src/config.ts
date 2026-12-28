import path from 'node:path';
import crypto from 'node:crypto';

const env = process.env;

export const config = {
  port: Number(env.PORT ?? 8080),
  host: env.HOST ?? '0.0.0.0',
  dbPath: env.DB_PATH ?? path.resolve(process.cwd(), env.NODE_ENV === 'production' ? 'data/umbra.db' : '../data/umbra.db'),
  dataKey: env.DATA_KEY ?? 'umbra-dev-data-key-change-me',
  adminEmail: env.ADMIN_EMAIL ?? 'admin@umbra.local',
  adminPassword: env.ADMIN_PASSWORD ?? 'umbra-admin',
  demoSeed: (env.DEMO_SEED ?? 'true') !== 'false',
  workerEnabled: (env.WORKER_ENABLED ?? 'true') !== 'false',
  webDist: env.WEB_DIST ?? path.resolve(process.cwd(), env.NODE_ENV === 'production' ? 'web/dist' : '../web/dist'),
  secureCookies: (env.SECURE_COOKIES ?? 'false') === 'true',
  sessionTtlHours: Number(env.SESSION_TTL_HOURS ?? 24),
  publicUrl: env.PUBLIC_URL ?? '',
};

export function deriveKey(): Buffer {
  return crypto.createHash('sha256').update(config.dataKey).digest();
}
