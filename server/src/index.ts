import { config } from './config.js';
import { openDb } from './db.js';
import { ensureAdmin } from './auth.js';
import { buildApp } from './app.js';
import { seedDemo } from './seed/seed.js';
import { startScheduler } from './scheduler.js';

async function main() {
  const db = openDb(config.dbPath);
  ensureAdmin(db);
  const empty = (db.prepare('SELECT COUNT(*) c FROM sources').get() as { c: number }).c === 0;
  if (empty && config.demoSeed) {
    seedDemo(db, { liveConnectors: process.env.LIVE_CONNECTORS === 'true' });
  }
  const app = await buildApp(db, { logger: true });
  await app.listen({ port: config.port, host: config.host });
  if (config.workerEnabled) startScheduler(db);
  const shutdown = async () => {
    await app.close();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
