import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { openDatabase } from './db/connection.js';
import { loadReferenceData } from './ref/seed.js';
import { createApp } from './app.js';
import { createHttpHandler } from './http.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 8080);
const dbPath = process.env.DB_PATH ?? path.join('data', 'super-app.db');
const refPath = process.env.REF_DATA ?? path.join(here, 'ref', 'reference.ethiopia.json');

if (process.env.AUTH_DEV_CODES === 'true') {
  console.warn('WARNING: AUTH_DEV_CODES is on. Sign-in codes are returned in responses. Never use this in production.');
}

mkdirSync(path.dirname(dbPath), { recursive: true });
const db = openDatabase(dbPath);
loadReferenceData(db, JSON.parse(readFileSync(refPath, 'utf8')));

const app = createApp({ db });
const server = http.createServer(createHttpHandler({ app, webDir: path.join(here, 'web') }));
server.listen(port, () => console.log(`super-app listening on http://localhost:${port}`));

const shutdown = () => server.close(() => { db.close(); process.exit(0); });
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
