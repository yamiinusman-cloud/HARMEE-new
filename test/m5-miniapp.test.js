import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './fixtures.js';

let s;
before(async () => { s = await setup(); });
after(async () => { await s.ctx.close(); });

const RETENTION = 'Booking data is kept for 30 days after you stop using the mini-app.';
const DEFAULT_PERMS = [
  { code: 'profile.name', purpose: 'Show your name on bookings' },
  { code: 'city.default', purpose: 'Show services in your city' },
  { code: 'directory.record', purpose: 'Show the clinic details' },
  { code: 'notifications.send', purpose: 'Send appointment reminders' },
];
const rnd = () => Math.random().toString(36).slice(2, 8);

async function submit(editor, recordId, { permissions = DEFAULT_PERMS, serviceAreas = [{ cityCode: 'CITY_A' }] } = {}) {
  return s.ctx.call('POST', '/v1/operator/mini-apps', {
    token: editor.token,
    body: {
      displayName: `Booking ${rnd()}`, shortDescription: 'Book appointments online',
      linkedRecordId: recordId, operatorContact: '+251 11 000 0002', supportRoute: 'support@example.test',
      manifest: { serviceAreas, permissions }, dataRetentionStatement: RETENTION,
    },
  });
}

// Creates a mini-app, approves it, and returns handles for the app's operator and linked record.
async function approvedApp(opts = {}) {
  const org = await s.createOrg();
  const recordId = await s.publishedRecord(org);
  const editor = await s.makeEditor(org, recordId);
  const sub = await submit(editor, recordId, opts);
  assert.equal(sub.status, 201, JSON.stringify(sub.body));
  const appId = sub.body.data.miniAppId;
  const versionId = sub.body.data.versionId;
  const approve = await s.ctx.call('POST', `/v1/review/mini-apps/${appId}/versions/${versionId}`, {
    token: s.reviewer.token, body: { decision: 'approve' },
  });
  assert.equal(approve.status, 200, JSON.stringify(approve.body));
  return { appId, versionId, editor, recordId, org };
}

async function grant(user, appId, permissionCode, action = 'grant') {
  return s.ctx.call('PUT', `/v1/me/mini-app-grants/${appId}`, { token: user.token, body: { permissionCode, action } });
}

async function bridge(user, appId, method, body = {}) {
  return s.ctx.call('POST', `/v1/mini-apps/${appId}/bridge/${method}`, { token: user.token, body });
}

test('submission requires an editor of the organization and a verified linked record', async () => {
  const org = await s.createOrg();
  const unverified = await s.createRecord(org);
  const editor = await s.makeEditor(org, await s.publishedRecord(org));
  const notEditor = await submit(s.citizen, unverified);
  assert.equal(notEditor.status, 403);
  const unverifiedRes = await submit(editor, unverified);
  assert.equal(unverifiedRes.status, 409);
  assert.equal(unverifiedRes.body.error.code, 'RECORD_NOT_VERIFIED');
});

test('automated checks reject unknown permissions, duplicates, short retention, and unknown cities', async () => {
  const org = await s.createOrg();
  const recordId = await s.publishedRecord(org);
  const editor = await s.makeEditor(org, recordId);
  assert.equal((await submit(editor, recordId, { permissions: [{ code: 'payments.take', purpose: 'Take money from users' }] })).status, 400);
  assert.equal((await submit(editor, recordId, { permissions: [DEFAULT_PERMS[0], DEFAULT_PERMS[0]] })).status, 400);
  assert.equal((await submit(editor, recordId, { serviceAreas: [{ cityCode: 'NOWHERE' }] })).status, 400);
  const shortRetention = await s.ctx.call('POST', '/v1/operator/mini-apps', {
    token: editor.token, body: { displayName: 'X', linkedRecordId: recordId, operatorContact: '+251 11 000 0002',
      supportRoute: 'support@example.test', manifest: { serviceAreas: [{ cityCode: 'CITY_A' }], permissions: [] }, dataRetentionStatement: 'short' },
  });
  assert.equal(shortRetention.status, 400);
});

test('payment fields are rejected on mini-app submission', async () => {
  const org = await s.createOrg();
  const recordId = await s.publishedRecord(org);
  const editor = await s.makeEditor(org, recordId);
  const res = await s.ctx.call('POST', '/v1/operator/mini-apps', {
    token: editor.token, body: { displayName: 'Shop', linkedRecordId: recordId, operatorContact: '+251 11 000 0002',
      supportRoute: 'support@example.test', manifest: { serviceAreas: [{ cityCode: 'CITY_A' }], permissions: [] },
      dataRetentionStatement: RETENTION, checkout: true },
  });
  assert.equal(res.status, 422);
});

test('a reviewer cannot approve their own submission', async () => {
  const org = await s.createOrg();
  const recordId = await s.publishedRecord(org);
  const editor = await s.makeEditor(org, recordId);
  grantRoleReviewer(editor.userId);
  const sub = await submit(editor, recordId);
  const res = await s.ctx.call('POST', `/v1/review/mini-apps/${sub.body.data.miniAppId}/versions/${sub.body.data.versionId}`, {
    token: editor.token, body: { decision: 'approve' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'SELF_REVIEW_NOT_ALLOWED');
});

function grantRoleReviewer(userId) {
  s.ctx.db.prepare(`INSERT OR IGNORE INTO iam_role_assignments (assignment_id, user_id, role, granted_at)
    VALUES (?, ?, 'reviewer', ?)`).run(`r-${userId}`, userId, new Date().toISOString());
}

test('rejected submissions expose the reason and accept a resubmitted version', async () => {
  const org = await s.createOrg();
  const recordId = await s.publishedRecord(org);
  const editor = await s.makeEditor(org, recordId);
  const sub = await submit(editor, recordId);
  const appId = sub.body.data.miniAppId;
  const rejected = await s.ctx.call('POST', `/v1/review/mini-apps/${appId}/versions/${sub.body.data.versionId}`, {
    token: s.reviewer.token, body: { decision: 'reject', reviewNote: 'The retention statement does not name the data kept.' },
  });
  assert.equal(rejected.body.data.status, 'rejected');
  const view = await s.ctx.call('GET', `/v1/operator/mini-apps/${appId}`, { token: editor.token });
  assert.equal(view.body.data.status, 'rejected');
  assert.ok(view.body.data.reviews[0].notes.includes('retention'));

  const resub = await s.ctx.call('POST', `/v1/operator/mini-apps/${appId}/versions`, {
    token: editor.token, body: { manifest: { serviceAreas: [{ cityCode: 'CITY_A' }], permissions: DEFAULT_PERMS }, dataRetentionStatement: RETENTION },
  });
  assert.equal(resub.status, 201);
  assert.equal(resub.body.data.versionNumber, 2);
  const approved = await s.ctx.call('POST', `/v1/review/mini-apps/${appId}/versions/${resub.body.data.versionId}`, {
    token: s.reviewer.token, body: { decision: 'approve' },
  });
  assert.equal(approved.body.data.status, 'approved');
});

test('the catalog lists approved apps only in their approved city, with operator contact and support route', async () => {
  const { appId, recordId } = await approvedApp({ serviceAreas: [{ cityCode: 'CITY_A' }] });
  const inA = await s.ctx.call('GET', '/v1/mini-apps?city=CITY_A', { token: s.citizen.token });
  const found = inA.body.data.items.find((i) => i.miniAppId === appId);
  assert.ok(found);
  assert.equal(found.operatorContact, '+251 11 000 0002');
  assert.equal(found.supportRoute, 'support@example.test');
  assert.equal(found.linkedRecord.id, recordId);
  assert.ok(!(await s.ctx.call('GET', '/v1/mini-apps?city=CITY_B')).body.data.items.some((i) => i.miniAppId === appId));
});

test('users see catalog entries for their default city when no city is named', async () => {
  const { appId } = await approvedApp({ serviceAreas: [{ cityCode: 'CITY_A' }] });
  const res = await s.ctx.call('GET', '/v1/mini-apps', { token: s.citizen.token });
  assert.equal(res.body.data.filteredCity.code, 'CITY_A');
  assert.ok(res.body.data.items.some((i) => i.miniAppId === appId));
});

test('users can grant only permissions the app declared and approved, and can revoke them', async () => {
  const { appId } = await approvedApp({ permissions: [DEFAULT_PERMS[0]] });
  const undeclared = await grant(s.citizen, appId, 'location.current');
  assert.equal(undeclared.status, 400);
  const granted = await grant(s.citizen, appId, 'profile.name');
  assert.equal(granted.body.data.granted, true);
  const list = await s.ctx.call('GET', '/v1/me/mini-app-grants', { token: s.citizen.token });
  assert.ok(list.body.data.grants.some((g) => g.miniAppId === appId && g.permissionCode === 'profile.name'));
  const revoked = await grant(s.citizen, appId, 'profile.name', 'revoke');
  assert.equal(revoked.body.data.granted, false);
});

test('bridge: a call without a grant is denied and the denial is audited', async () => {
  const { appId } = await approvedApp({ permissions: [DEFAULT_PERMS[0]] });
  const res = await bridge(s.citizen, appId, 'profile.getName');
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'PERMISSION_NOT_GRANTED');
  const row = s.ctx.db.prepare(`SELECT decision, denial_reason_code FROM miniapp_bridge_audit_events
    WHERE mini_app_id = ? ORDER BY created_at DESC LIMIT 1`).get(appId);
  assert.equal(row.decision, 'denied');
  assert.equal(row.denial_reason_code, 'PERMISSION_NOT_GRANTED');
});

test('bridge: a method whose permission was not declared is denied even when the user has other grants', async () => {
  const { appId } = await approvedApp({ permissions: [DEFAULT_PERMS[0]] });
  await grant(s.citizen, appId, 'profile.name');
  const res = await bridge(s.citizen, appId, 'city.getDefault');
  assert.equal(res.body.error.code, 'PERMISSION_NOT_DECLARED');
});

test('bridge: with a grant, the call succeeds and returns only the granted field', async () => {
  const { appId } = await approvedApp({ permissions: [DEFAULT_PERMS[0]] });
  await grant(s.citizen, appId, 'profile.name');
  const res = await bridge(s.citizen, appId, 'profile.getName');
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body.data), ['displayName']);
});

test('bridge: unknown methods are denied', async () => {
  const { appId } = await approvedApp();
  const res = await bridge(s.citizen, appId, 'wallet.transfer');
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'UNKNOWN_METHOD');
});

test('bridge: notifications require the user consent and are rate-limited', async () => {
  const { appId } = await approvedApp({ permissions: [DEFAULT_PERMS[3]] });
  const user = await s.newUser('notify');
  await grant(user, appId, 'notifications.send');
  const noConsent = await bridge(user, appId, 'notifications.send', { message: 'Your appointment is tomorrow.' });
  assert.equal(noConsent.body.error.code, 'CONSENT_REQUIRED');

  await s.ctx.call('PUT', '/v1/me/consents', { token: user.token, body: { purpose: 'notifications', policyVersion: 'v1', decision: 'granted' } });
  for (let i = 0; i < 5; i++) {
    const ok = await bridge(user, appId, 'notifications.send', { message: `Reminder ${i}` });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  }
  const limited = await bridge(user, appId, 'notifications.send', { message: 'One more' });
  assert.equal(limited.body.error.code, 'RATE_LIMITED');
});

test('bridge: linked-record access returns only the app\'s own linked record', async () => {
  const { appId, recordId } = await approvedApp({ permissions: [DEFAULT_PERMS[2]] });
  await grant(s.citizen, appId, 'directory.record');
  const res = await bridge(s.citizen, appId, 'directory.getLinkedRecord', { recordId: 'some-other-record' });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.record.recordId, recordId);
});

test('suspension disables bridge access immediately and removes the app from the catalog', async () => {
  const { appId } = await approvedApp({ permissions: [DEFAULT_PERMS[0]] });
  await grant(s.citizen, appId, 'profile.name');
  assert.equal((await bridge(s.citizen, appId, 'profile.getName')).status, 200);

  const sus = await s.ctx.call('POST', `/v1/review/mini-apps/${appId}/suspend`, {
    token: s.reviewer.token, body: { reason: 'Complaints about incorrect appointment times.' },
  });
  assert.equal(sus.body.data.status, 'suspended');
  const after = await bridge(s.citizen, appId, 'profile.getName');
  assert.equal(after.body.error.code, 'APP_NOT_ACTIVE');
  const catalog = await s.ctx.call('GET', '/v1/mini-apps?city=CITY_A', { token: s.citizen.token });
  assert.ok(!catalog.body.data.items.some((i) => i.miniAppId === appId));
});

test('removal revokes every grant and records a deletion due date', async () => {
  const { appId } = await approvedApp({ permissions: [DEFAULT_PERMS[0]] });
  await grant(s.citizen, appId, 'profile.name');
  const res = await s.ctx.call('POST', `/v1/review/mini-apps/${appId}/remove`, {
    token: s.reviewer.token, body: { reason: 'Operator exited the platform.' },
  });
  assert.equal(res.body.data.status, 'removed');
  assert.ok(res.body.data.deletionDueAt);
  const grants = s.ctx.db.prepare('SELECT COUNT(*) AS n FROM miniapp_user_permission_grants WHERE mini_app_id = ? AND revoked_at IS NULL').get(appId);
  assert.equal(grants.n, 0);
  assert.equal((await bridge(s.citizen, appId, 'profile.getName')).body.error.code, 'APP_NOT_ACTIVE');
});

test('only reviewers can review, suspend, or remove', async () => {
  const { appId, versionId } = await approvedApp();
  assert.equal((await s.ctx.call('GET', '/v1/review/queue', { token: s.citizen.token })).status, 403);
  assert.equal((await s.ctx.call('POST', `/v1/review/mini-apps/${appId}/suspend`, { token: s.citizen.token,
    body: { reason: 'Not a reviewer.' } })).status, 403);
  assert.ok(versionId);
});

test('approving a new version retires the previous one and keeps the app live meanwhile', async () => {
  const { appId, editor } = await approvedApp();
  const v2 = await s.ctx.call('POST', `/v1/operator/mini-apps/${appId}/versions`, {
    token: editor.token, body: { manifest: { serviceAreas: [{ cityCode: 'CITY_A' }], permissions: [DEFAULT_PERMS[0]] }, dataRetentionStatement: RETENTION },
  });
  const live = await s.ctx.call('GET', '/v1/mini-apps?city=CITY_A', { token: s.citizen.token });
  assert.ok(live.body.data.items.some((i) => i.miniAppId === appId));
  await s.ctx.call('POST', `/v1/review/mini-apps/${appId}/versions/${v2.body.data.versionId}`, {
    token: s.reviewer.token, body: { decision: 'approve' },
  });
  const retired = s.ctx.db.prepare(`SELECT COUNT(*) AS n FROM miniapp_versions WHERE mini_app_id = ? AND status = 'retired'`).get(appId);
  assert.equal(retired.n, 1);
});
