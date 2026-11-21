import http from 'node:http';
import { readFileSync } from 'node:fs';
import { openDatabase } from '../src/db/connection.js';
import { loadReferenceData } from '../src/ref/seed.js';
import { createApp } from '../src/app.js';

const reference = JSON.parse(readFileSync(new URL('../src/ref/reference.sample.json', import.meta.url), 'utf8'));

// Starts the app on an ephemeral port with an in-memory database and sample reference data.
export async function startTestServer() {
  const db = openDatabase(':memory:');
  loadReferenceData(db, reference);
  const app = createApp({ db, logger: { error() {} } });
  const server = http.createServer((req, res) => app.handle(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, path, { token, body } = {}) {
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + path, {
      method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }

  return { db, app, base, port: server.address().port, call, close: () => new Promise((resolve) => server.close(resolve)) };
}

export const validSignup = (overrides = {}) => ({
  displayName: 'Test Citizen',
  email: `citizen-${Math.random().toString(36).slice(2)}@example.test`,
  registration: { regionCode: 'REGION_A', cityCode: 'CITY_A', subcityCode: 'SUB_A1', kebeleCode: 'KEB_A1_01' },
  consents: [{ purpose: 'directory_personalization', policyVersion: '2026-11-01', decision: 'granted' }],
  ...overrides,
});
