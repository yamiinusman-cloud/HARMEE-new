import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './fixtures.js';
import { createHttpHandler } from '../src/http.js';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
let s;
let web;
before(async () => {
  process.env.AUTH_DEV_CODES = 'true';
  s = await setup();
  const handler = createHttpHandler({ app: s.ctx.app, webDir: path.join(here, '..', 'src', 'web') });
  web = http.createServer(handler);
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
});
after(async () => {
  delete process.env.AUTH_DEV_CODES;
  await new Promise((r) => web.close(r));
  await s.ctx.close();
});

const base = () => `http://127.0.0.1:${web.address().port}`;

// ---- sign-in with one-time codes ----

test('sign-in: an unknown contact gets the same answer and no code', async () => {
  const res = await s.ctx.call('POST', '/v1/auth/code', { body: { email: 'nobody-here@example.test' } });
  assert.equal(res.status, 202);
  assert.equal(res.body.data.devCode, undefined);
});

test('sign-in: a known contact gets a code and can sign in with it', async () => {
  const email = `signin-${Date.now()}@example.test`;
  await s.ctx.call('POST', '/v1/auth/signup', { body: { displayName: 'Returning', email,
    registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
  const req = await s.ctx.call('POST', '/v1/auth/code', { body: { email } });
  assert.match(req.body.data.devCode, /^\d{6}$/);
  const session = await s.ctx.call('POST', '/v1/auth/session', { body: { email, code: req.body.data.devCode } });
  assert.equal(session.status, 200);
  assert.equal(session.body.data.user.displayName, 'Returning');
  const me = await s.ctx.call('GET', '/v1/me', { token: session.body.data.token });
  assert.equal(me.status, 200);
});

test('sign-in: wrong codes are refused and lock after five attempts; the code is single-use', async () => {
  const email = `lock-${Date.now()}@example.test`;
  await s.ctx.call('POST', '/v1/auth/signup', { body: { displayName: 'Locky', email,
    registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
  const req = await s.ctx.call('POST', '/v1/auth/code', { body: { email } });
  const real = req.body.data.devCode;
  const wrong = real === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) {
    const r = await s.ctx.call('POST', '/v1/auth/session', { body: { email, code: wrong } });
    assert.equal(r.body.error.code, 'INVALID_CODE');
  }
  const locked = await s.ctx.call('POST', '/v1/auth/session', { body: { email, code: real } });
  assert.equal(locked.body.error.code, 'CODE_LOCKED');

  const req2 = await s.ctx.call('POST', '/v1/auth/code', { body: { email } });
  const ok = await s.ctx.call('POST', '/v1/auth/session', { body: { email, code: req2.body.data.devCode } });
  assert.equal(ok.status, 200);
  const reuse = await s.ctx.call('POST', '/v1/auth/session', { body: { email, code: req2.body.data.devCode } });
  assert.equal(reuse.status, 401);
});

test('sign-in: codes are hashed at rest', async () => {
  const email = `hash-${Date.now()}@example.test`;
  await s.ctx.call('POST', '/v1/auth/signup', { body: { displayName: 'Hash', email, registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
  const req = await s.ctx.call('POST', '/v1/auth/code', { body: { email } });
  const rows = s.ctx.db.prepare('SELECT code_hash FROM iam_login_codes WHERE contact = ?').all(email);
  assert.ok(rows.length >= 1);
  assert.ok(rows.every((r) => !r.code_hash.includes(req.body.data.devCode)));
});

test('sign-in: rate limit on code requests', async () => {
  const email = `rate-${Date.now()}@example.test`;
  await s.ctx.call('POST', '/v1/auth/signup', { body: { displayName: 'Rate', email, registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
  for (let i = 0; i < 3; i++) await s.ctx.call('POST', '/v1/auth/code', { body: { email } });
  const fourth = await s.ctx.call('POST', '/v1/auth/code', { body: { email } });
  assert.equal(fourth.status, 429);
});

test('sign-out revokes only the presented session', async () => {
  const email = `out-${Date.now()}@example.test`;
  const signup = await s.ctx.call('POST', '/v1/auth/signup', { body: { displayName: 'Out', email, registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
  const tokenA = signup.body.data.token;
  const req = await s.ctx.call('POST', '/v1/auth/code', { body: { email } });
  const tokenB = (await s.ctx.call('POST', '/v1/auth/session', { body: { email, code: req.body.data.devCode } })).body.data.token;
  await s.ctx.call('POST', '/v1/me/sign-out', { token: tokenA });
  assert.equal((await s.ctx.call('GET', '/v1/me', { token: tokenA })).status, 401);
  assert.equal((await s.ctx.call('GET', '/v1/me', { token: tokenB })).status, 200);
});

test('roles are included in the profile', async () => {
  const me = await s.ctx.call('GET', '/v1/me', { token: s.verifier.token });
  assert.ok(me.body.data.roles.includes('verifier'));
  const citizenMe = await s.ctx.call('GET', '/v1/me', { token: s.citizen.token });
  assert.deepEqual(citizenMe.body.data.roles, []);
});

// ---- read endpoints for the screens ----

test('reference data lists regions, cities, subcities, kebeles, and categories', async () => {
  const res = await s.ctx.call('GET', '/v1/reference');
  assert.equal(res.status, 200);
  assert.ok(res.body.data.cities.some((c) => c.code === 'CITY_A' && c.regionCode === 'REGION_A'));
  assert.ok(res.body.data.kebeles.some((k) => k.code === 'KEB_A1_01' && k.subcityCode === 'SUB_A1'));
  assert.ok(res.body.data.categories.some((c) => c.code === 'HEALTH_FACILITY' && c.stalenessDays === 90));
});

test('draft records are visible to the organization editor and verifiers, not to others', async () => {
  const org = await s.createOrg();
  const draft = await s.createRecord(org);
  assert.equal((await s.ctx.call('GET', `/v1/directory/records/${draft}`)).status, 404);
  assert.equal((await s.ctx.call('GET', `/v1/directory/records/${draft}`, { token: s.citizen.token })).status, 404);
  const verifierView = await s.ctx.call('GET', `/v1/directory/records/${draft}`, { token: s.verifier.token });
  assert.equal(verifierView.status, 200);
  assert.equal(verifierView.body.data.visibility, 'internal');
  const editor = await s.makeEditor(org, await s.publishedRecord(org));
  assert.equal((await s.ctx.call('GET', `/v1/directory/records/${draft}`, { token: editor.token })).status, 200);
});

test('editors see their organizations and records', async () => {
  const org = await s.createOrg();
  const recordId = await s.publishedRecord(org);
  const editor = await s.makeEditor(org, recordId);
  const res = await s.ctx.call('GET', '/v1/me/organizations', { token: editor.token });
  assert.equal(res.body.data.organizations.length, 1);
  assert.ok(res.body.data.organizations[0].records.some((r) => r.recordId === recordId));
  const none = await s.ctx.call('GET', '/v1/me/organizations', { token: s.citizen.token });
  assert.equal(none.body.data.organizations.length, 0);
});

test('admin organization list is admin-only', async () => {
  assert.equal((await s.ctx.call('GET', '/v1/admin/organizations', { token: s.admin.token })).status, 200);
  assert.equal((await s.ctx.call('GET', '/v1/admin/organizations', { token: s.citizen.token })).status, 403);
});

test('verifier queue names records and update detail shows the proposed changes', async () => {
  const org = await s.createOrg();
  const recordId = await s.publishedRecord(org);
  const editor = await s.makeEditor(org, recordId);
  const rec = await s.ctx.call('GET', `/v1/directory/records/${recordId}`);
  const sub = await s.ctx.call('POST', `/v1/directory/records/${recordId}/updates`, { token: editor.token,
    body: { baseVersion: rec.body.data.version, changes: { openingHours: [{ day: 2, opens: '09:00', closes: '12:00' }] } } });
  const queue = await s.ctx.call('GET', '/v1/verify/queue', { token: s.verifier.token });
  const item = queue.body.data.updates.find((u) => u.update_submission_id === sub.body.data.updateSubmissionId);
  assert.ok(item.record_name);
  const detail = await s.ctx.call('GET', `/v1/verify/updates/${sub.body.data.updateSubmissionId}`, { token: s.verifier.token });
  assert.equal(detail.body.data.proposedChanges.openingHours[0].day, 2);
  assert.equal((await s.ctx.call('GET', `/v1/verify/updates/${sub.body.data.updateSubmissionId}`, { token: s.citizen.token })).status, 403);
});

test('reviewer sees full version detail and the live app list', async () => {
  const org = await s.createOrg();
  const recordId = await s.publishedRecord(org);
  const editor = await s.makeEditor(org, recordId);
  const sub = await s.ctx.call('POST', '/v1/operator/mini-apps', { token: editor.token, body: {
    displayName: 'Detail App', linkedRecordId: recordId, operatorContact: '+251 11 000 0003', supportRoute: 'help@example.test',
    manifest: { serviceAreas: [{ cityCode: 'CITY_A' }], permissions: [{ code: 'profile.name', purpose: 'Show your name on bookings' }] },
    dataRetentionStatement: 'Data is kept for 30 days after you stop using the mini-app.' } });
  const detail = await s.ctx.call('GET', `/v1/review/mini-apps/${sub.body.data.miniAppId}/versions/${sub.body.data.versionId}`, { token: s.reviewer.token });
  assert.equal(detail.status, 200);
  assert.equal(detail.body.data.permissions[0].code, 'profile.name');
  assert.equal(detail.body.data.linkedRecordName !== undefined, true);
  const queue = await s.ctx.call('GET', '/v1/review/queue', { token: s.reviewer.token });
  assert.ok(Array.isArray(queue.body.data.liveApps));
  const mine = await s.ctx.call('GET', '/v1/operator/mini-apps', { token: editor.token });
  assert.ok(mine.body.data.miniApps.some((a) => a.miniAppId === sub.body.data.miniAppId));
});

// ---- static web app ----

test('the web app is served with a strict content security policy', async () => {
  const res = await fetch(`${base()}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const csp = res.headers.get('content-security-policy');
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  const html = await res.text();
  assert.ok(!/<script>(?!\s*<\/)/.test(html), 'no inline scripts');
});

test('only whitelisted static files are served; traversal is refused', async () => {
  assert.equal((await fetch(`${base()}/app.js`)).status, 200);
  assert.equal((await fetch(`${base()}/styles.css`)).status, 200);
  assert.equal((await fetch(`${base()}/../package.json`)).status, 404);
  assert.equal((await fetch(`${base()}/server.js`)).status, 404);
  assert.equal((await fetch(`${base()}/%2e%2e/package.json`)).status, 404);
  assert.equal((await fetch(`${base()}/`, { method: 'POST' })).status, 405);
});

test('the API is reachable through the same server as the web app', async () => {
  const res = await fetch(`${base()}/v1/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).data.status, 'ok');
});
