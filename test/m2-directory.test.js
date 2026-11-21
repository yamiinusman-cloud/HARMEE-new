import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, validSignup } from './helpers.js';
import { grantRole } from '../src/kernel/rbac.js';

let ctx;
let admin;
let verifier;
let citizen;
let stamp = 0;

before(async () => {
  ctx = await startTestServer();
  admin = await newUser('admin');
  verifier = await newUser('verifier');
  citizen = await newUser('citizen');
  grantRole(ctx.db, admin.userId, 'admin');
  grantRole(ctx.db, verifier.userId, 'verifier');
});
after(async () => { await ctx.close(); });

async function newUser(label, overrides = {}) {
  stamp += 1;
  const res = await ctx.call('POST', '/v1/auth/signup', {
    body: validSignup({ displayName: label, email: `${label}-${stamp}@example.test`, ...overrides }),
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: res.body.data.token, userId: res.body.data.user.userId };
}

async function createOrg(name = `Org ${++stamp}`) {
  const res = await ctx.call('POST', '/v1/admin/organizations', {
    token: admin.token,
    body: { displayName: name, organizationType: 'health_facility' },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.organizationId;
}

async function createRecord(orgId, extra = {}) {
  const res = await ctx.call('POST', `/v1/admin/organizations/${orgId}/records`, {
    token: admin.token,
    body: {
      recordName: `Clinic ${++stamp} Unique`,
      categoryCode: 'HEALTH_FACILITY',
      cityCode: 'CITY_A',
      subcityCode: 'SUB_A1',
      details: { publicPhone: '+251 11 000 0001', landmark: 'Opposite the old bus station' },
      ...extra,
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.recordId;
}

async function verify(recordId, extra = {}) {
  return ctx.call('POST', `/v1/verify/records/${recordId}`, {
    token: verifier.token,
    body: { outcome: 'verified', evidenceSummary: 'Visited the site and confirmed details.', sourceType: 'verifier_visit', ...extra },
  });
}

async function publishedRecord(orgId) {
  const id = await createRecord(orgId);
  const v = await verify(id);
  assert.equal(v.status, 200, JSON.stringify(v.body));
  return id;
}

// Claims an organization for a citizen and verifies the claim, returning the citizen's session.
async function makeEditor(orgId, recordId) {
  const editor = await newUser('editor');
  const claim = await ctx.call('POST', '/v1/directory/claims', {
    token: editor.token,
    body: { recordId, evidenceNote: 'Official letter from the clinic director.' },
  });
  assert.equal(claim.status, 201, JSON.stringify(claim.body));
  const decided = await ctx.call('POST', `/v1/verify/claims/${claim.body.data.claimId}`, {
    token: verifier.token, body: { decision: 'approve' },
  });
  assert.equal(decided.status, 200, JSON.stringify(decided.body));
  return editor;
}

test('a draft record is hidden from public search and detail until verified', async () => {
  const orgId = await createOrg();
  const recordId = await createRecord(orgId);

  const detail = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  assert.equal(detail.status, 404);

  const search = await ctx.call('GET', '/v1/directory/search?city=CITY_A&limit=50');
  assert.ok(!search.body.data.items.some((i) => i.recordId === recordId));

  const v = await verify(recordId);
  assert.equal(v.status, 200);
  assert.equal(v.body.data.status, 'published');

  const after = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  assert.equal(after.status, 200);
  assert.equal(after.body.data.provenance.isVerified, true);
  assert.equal(after.body.data.provenance.verificationSource, 'verifier_visit');
  assert.ok(after.body.data.provenance.lastVerifiedAt);
  assert.ok(after.body.data.provenance.stalenessDeadline);
});

test('database constraint refuses to publish an unverified record', async () => {
  const orgId = await createOrg();
  const recordId = await createRecord(orgId);
  assert.throws(() => ctx.db.prepare(`UPDATE directory_records SET status = 'published' WHERE record_id = ?`).run(recordId),
    /CHECK constraint failed/);
});

test('anonymous search requires a city; authenticated search defaults to the user city', async () => {
  const anon = await ctx.call('GET', '/v1/directory/search');
  assert.equal(anon.status, 400);
  assert.equal(anon.body.error.code, 'CITY_REQUIRED');

  const defaults = await ctx.call('GET', '/v1/directory/search', { token: citizen.token });
  assert.equal(defaults.status, 200);
  assert.equal(defaults.body.data.filteredCity.code, 'CITY_A');
  assert.equal(defaults.body.data.filterSource, 'default');
});

test('explicit city overrides the default and results are scoped to that city', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const recordName = (await ctx.call('GET', `/v1/directory/records/${recordId}`)).body.data.name;

  const inA = await ctx.call('GET', '/v1/directory/search?city=CITY_A&limit=50', { token: citizen.token });
  assert.equal(inA.body.data.filterSource, 'explicit');
  assert.ok(inA.body.data.items.some((i) => i.name === recordName));

  const inB = await ctx.call('GET', '/v1/directory/search?city=CITY_B&limit=50', { token: citizen.token });
  assert.equal(inB.body.data.filteredCity.code, 'CITY_B');
  assert.equal(inB.body.data.filterSource, 'explicit');
  assert.ok(!inB.body.data.items.some((i) => i.name === recordName));
});

test('text, category, and subcity filters narrow results; LIKE wildcards are literal', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const name = (await ctx.call('GET', `/v1/directory/records/${recordId}`)).body.data.name;

  const byText = await ctx.call('GET', `/v1/directory/search?city=CITY_A&q=${encodeURIComponent(name)}`);
  assert.equal(byText.body.data.items.length, 1);

  const byCategory = await ctx.call('GET', '/v1/directory/search?city=CITY_A&category=PHARMACY&limit=50');
  assert.ok(!byCategory.body.data.items.some((i) => i.recordId === recordId));

  const wildcard = await ctx.call('GET', '/v1/directory/search?city=CITY_A&q=%25');
  assert.equal(wildcard.body.data.items.length, 0);
});

test('stale records remain visible with a warning; re-verification restores them', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  ctx.db.prepare(`UPDATE directory_records SET staleness_deadline = '2020-01-01T00:00:00.000Z' WHERE record_id = ?`).run(recordId);

  const detail = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  assert.equal(detail.body.data.effectiveStatus, 'stale');
  assert.equal(detail.body.data.staleWarning, true);

  const search = await ctx.call('GET', '/v1/directory/search?city=CITY_A&limit=50');
  const item = search.body.data.items.find((i) => i.recordId === recordId);
  assert.ok(item);
  assert.equal(item.effectiveStatus, 'stale');

  const queue = await ctx.call('GET', '/v1/verify/queue', { token: verifier.token });
  assert.ok(queue.body.data.records.some((r) => r.record_id === recordId));

  await verify(recordId);
  const restored = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  assert.equal(restored.body.data.effectiveStatus, 'published');
});

test('records without coordinates are listed but not map-pinnable', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const detail = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  assert.equal(detail.body.data.mapPinnable, false);
  assert.equal(detail.body.data.location, null);
});

test('only verifiers can read the queue or decide verification', async () => {
  const anon = await ctx.call('GET', '/v1/verify/queue');
  assert.equal(anon.status, 401);
  const notVerifier = await ctx.call('GET', '/v1/verify/queue', { token: citizen.token });
  assert.equal(notVerifier.status, 403);
  const orgId = await createOrg();
  const recordId = await createRecord(orgId);
  const attempt = await ctx.call('POST', `/v1/verify/records/${recordId}`, {
    token: citizen.token, body: { outcome: 'verified', evidenceSummary: 'I checked it myself.', sourceType: 'verifier_visit' },
  });
  assert.equal(attempt.status, 403);
});

test('only admins can create organizations and records', async () => {
  const res = await ctx.call('POST', '/v1/admin/organizations', {
    token: citizen.token, body: { displayName: 'Nope', organizationType: 'business' },
  });
  assert.equal(res.status, 403);
});

test('an editor can apply low-risk updates immediately and each change creates a version', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const editor = await makeEditor(orgId, recordId);

  const before = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  const res = await ctx.call('POST', `/v1/directory/records/${recordId}/updates`, {
    token: editor.token,
    body: { baseVersion: before.body.data.version, changes: { publicPhone: '+251 11 555 0101' } },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.status, 'auto_accepted');

  const after = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  assert.equal(after.body.data.contact.phone, '+251 11 555 0101');
  assert.equal(after.body.data.version, before.body.data.version + 1);

  const versions = ctx.db.prepare('SELECT COUNT(*) AS n FROM directory_record_versions WHERE record_id = ?').get(recordId);
  assert.equal(versions.n, 3); // creation, verification, low-risk update
});

test('high-risk changes wait for verifier approval and are invisible until then', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const editor = await makeEditor(orgId, recordId);
  const before = await ctx.call('GET', `/v1/directory/records/${recordId}`);

  const submitted = await ctx.call('POST', `/v1/directory/records/${recordId}/updates`, {
    token: editor.token,
    body: {
      baseVersion: before.body.data.version,
      changes: { openingHours: [{ day: 1, opens: '08:00', closes: '17:00' }] },
    },
  });
  assert.equal(submitted.status, 202);
  assert.equal(submitted.body.data.status, 'pending_verification');

  const hidden = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  assert.deepEqual(hidden.body.data.openingHours, []);

  const updateId = submitted.body.data.updateSubmissionId;
  const queue = await ctx.call('GET', '/v1/verify/queue', { token: verifier.token });
  assert.ok(queue.body.data.updates.some((u) => u.update_submission_id === updateId));

  const approved = await ctx.call('POST', `/v1/verify/updates/${updateId}`, {
    token: verifier.token, body: { decision: 'approve' },
  });
  assert.equal(approved.status, 200);

  const shown = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  assert.equal(shown.body.data.openingHours[0].opens, '08:00');
  assert.equal(shown.body.data.version, before.body.data.version + 1);
});

test('an update with any high-risk field is held in full, including its low-risk fields', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const editor = await makeEditor(orgId, recordId);
  const before = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  const res = await ctx.call('POST', `/v1/directory/records/${recordId}/updates`, {
    token: editor.token,
    body: { baseVersion: before.body.data.version, changes: { publicPhone: '+251 11 999 9999', services: [{ name: 'Maternity' }] } },
  });
  assert.equal(res.status, 202);
  const detail = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  assert.equal(detail.body.data.contact.phone, '+251 11 000 0001');
});

test('editors cannot change records of other organizations or unknown fields', async () => {
  const orgA = await createOrg();
  const recordA = await publishedRecord(orgA);
  const orgB = await createOrg();
  const recordB = await publishedRecord(orgB);
  const editorB = await makeEditor(orgB, recordB);

  const crossOrg = await ctx.call('POST', `/v1/directory/records/${recordA}/updates`, {
    token: editorB.token, body: { baseVersion: 2, changes: { publicPhone: '+251 11 123 4567' } },
  });
  assert.equal(crossOrg.status, 403);
  assert.equal(crossOrg.body.error.code, 'NOT_ORGANIZATION_EDITOR');

  const sneaky = await ctx.call('POST', `/v1/directory/records/${recordB}/updates`, {
    token: editorB.token, body: { baseVersion: 2, changes: { status: 'published', isVerified: true } },
  });
  assert.equal(sneaky.status, 400);
});

test('stale base versions are rejected', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const editor = await makeEditor(orgId, recordId);
  const res = await ctx.call('POST', `/v1/directory/records/${recordId}/updates`, {
    token: editor.token, body: { baseVersion: 999, changes: { publicPhone: '+251 11 222 2222' } },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'VERSION_CONFLICT');
});

test('opening hours are validated: opens before closes, unique days, HH:MM', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const editor = await makeEditor(orgId, recordId);
  const base = { baseVersion: 2, changes: {} };
  const bad = [
    [{ day: 1, opens: '17:00', closes: '08:00' }],
    [{ day: 1, opens: '08:00', closes: '17:00' }, { day: 1, isClosed: true }],
    [{ day: 8, opens: '08:00', closes: '17:00' }],
    [{ day: 2, opens: '8am', closes: '17:00' }],
  ];
  for (const openingHours of bad) {
    const res = await ctx.call('POST', `/v1/directory/records/${recordId}/updates`, {
      token: editor.token, body: { ...base, changes: { openingHours } },
    });
    assert.equal(res.status, 400, JSON.stringify(openingHours));
  }
});

test('a verifier cannot approve their own high-risk submission', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const editor = await makeEditor(orgId, recordId);
  grantRole(ctx.db, editor.userId, 'verifier');
  const before = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  const sub = await ctx.call('POST', `/v1/directory/records/${recordId}/updates`, {
    token: editor.token, body: { baseVersion: before.body.data.version, changes: { landmark: 'Behind the post office' } },
  });
  const res = await ctx.call('POST', `/v1/verify/updates/${sub.body.data.updateSubmissionId}`, {
    token: editor.token, body: { decision: 'approve' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'SELF_REVIEW_NOT_ALLOWED');
});

test('a second open claim for the same organization is rejected', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const applicant = await newUser('applicant');
  const first = await ctx.call('POST', '/v1/directory/claims', {
    token: applicant.token, body: { recordId, evidenceNote: 'Letter of appointment from the owner.' },
  });
  assert.equal(first.status, 201);
  const second = await ctx.call('POST', '/v1/directory/claims', {
    token: applicant.token, body: { recordId, evidenceNote: 'Letter of appointment from the owner.' },
  });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'CLAIM_ALREADY_OPEN');
});

test('a citizen report enters the queue and never changes the published record', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const before = await ctx.call('GET', `/v1/directory/records/${recordId}`);

  const report = await ctx.call('POST', `/v1/directory/records/${recordId}/reports`, {
    token: citizen.token,
    body: { reportType: 'outdated', description: 'The clinic moved to the new building last month.' },
  });
  assert.equal(report.status, 201);
  assert.equal(report.body.data.status, 'submitted');

  const after = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  assert.deepEqual(after.body.data, before.body.data);

  const decided = await ctx.call('POST', `/v1/verify/reports/${report.body.data.reportId}`, {
    token: verifier.token, body: { decision: 'confirm' },
  });
  assert.equal(decided.body.data.status, 'confirmed');
  const still = await ctx.call('GET', `/v1/directory/records/${recordId}`);
  assert.deepEqual(still.body.data, before.body.data);
});

test('verifier decisions write audit events attributed to the verifier', async () => {
  const orgId = await createOrg();
  const recordId = await createRecord(orgId);
  await verify(recordId);
  const row = ctx.db.prepare(`SELECT actor_type, actor_id FROM platform_audit_events
    WHERE action = 'record.verified' AND entity = ? ORDER BY occurred_at DESC LIMIT 1`).get(recordId);
  assert.equal(row.actor_type, 'verifier');
  assert.equal(row.actor_id, verifier.userId);
});

test('payment fields are rejected on M2 endpoints too', async () => {
  const orgId = await createOrg();
  const recordId = await publishedRecord(orgId);
  const res = await ctx.call('POST', `/v1/directory/records/${recordId}/reports`, {
    token: citizen.token,
    body: { reportType: 'other', description: 'Charges a payment at the desk.', paymentMethod: 'cash' },
  });
  assert.equal(res.status, 422);
});
