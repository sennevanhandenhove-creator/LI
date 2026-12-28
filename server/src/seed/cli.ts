import fs from 'node:fs';
import { config } from '../config.js';
import { openDb } from '../db.js';
import { ensureAdmin } from '../auth.js';
import { seedDemo } from './seed.js';

const reset = process.argv.includes('--reset');
if (reset && config.dbPath !== ':memory:') for (const ext of ['', '-wal', '-shm']) fs.rmSync(config.dbPath + ext, { force: true });
const db = openDb(config.dbPath);
ensureAdmin(db);
if ((db.prepare('SELECT COUNT(*) c FROM sources').get() as { c: number }).c > 0) {
  console.log('Database already seeded. Use `npm run seed -- --reset` to start over.');
} else {
  seedDemo(db, { liveConnectors: process.argv.includes('--live') });
}
