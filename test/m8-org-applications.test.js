import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './fixtures.js';

let s;
before(async () => { s = await setup(); });
after(async () => { await s.ctx.close(); });

const application = (overrides = {}) => ({
  displayName: `Applicant Clinic ${Math.random().toString(36).slice(2, 7)}`,
  organizationType: 'health_facility', cityCode: 'CITY_A', publicPhone: '+251 11 000 0300',
  applicantRole: 'Clinic manager', evidenceNote: 'Business licence number 12345, signed by the director.',
  ...overrides,
});

test('an organization application stays pending and creates no organization until an admin approves it', async () => {
  const owner = await s.newUser('orgowner');
  const sub = await s.ctx.call('POST', '/v1/org/applications', { token: owner.token, body: application() });
  assert.equal(sub.status, 201, JSON.stringify(sub.body));
  assert.equal(sub.body.data.status, 'pending');

  const mine = await s.ctx.call('GET', '/v1/me/org-applications', { token: owner.token });
  assert.equal(mine.body.data.applications[0].status, 'pending');
  const orgs = await s.ctx.call('GET', '/v1/me/organizations', { token: owner.token });
  assert.equal(orgs.body.data.organizations.length, 0);

  const queue = await s.ctx.call('GET', '/v1/admin/organization-applications', { token: s.admin.token });
  const item = queue.body.data.applications.find((a) => a.applicationId === sub.body.data.applicationId);
  assert.ok(item);
  assert.ok(item.applicant.email);
});

test('approval creates the organization and makes the applicant its editor', async () => {
  const owner = await s.newUser('orgowner');
  const sub = await s.ctx.call('POST', '/v1/org/applications', { token: owner.token, body: application({ displayName: 'Approved Pharmacy' }) });
  const d = await s.ctx.call('POST', `/v1/admin/organization-applications/${sub.body.data.applicationId}`,
    { token: s.admin.token, body: { decision: 'approve' } });
  assert.equal(d.status, 200, JSON.stringify(d.body));
  const orgs = await s.ctx.call('GET', '/v1/me/organizations', { token: owner.token });
  assert.equal(orgs.body.data.organizations[0].id, d.body.data.organizationId);
  assert.equal(orgs.body.data.organizations[0].name, 'Approved Pharmacy');
  const again = await s.ctx.call('POST', `/v1/admin/organization-applications/${sub.body.data.applicationId}`,
    { token: s.admin.token, body: { decision: 'reject', reviewNote: 'Too late now' } });
  assert.equal(again.status, 409);
});

test('rejection needs a note and is shown to the applicant', async () => {
  const owner = await s.newUser('orgowner');
  const sub = await s.ctx.call('POST', '/v1/org/applications', { token: owner.token, body: application() });
  const url = `/v1/admin/organization-applications/${sub.body.data.applicationId}`;
  assert.equal((await s.ctx.call('POST', url, { token: s.admin.token, body: { decision: 'reject' } })).status, 400);
  const d = await s.ctx.call('POST', url, { token: s.admin.token, body: { decision: 'reject', reviewNote: 'Licence could not be confirmed.' } });
  assert.equal(d.status, 200);
  const mine = await s.ctx.call('GET', '/v1/me/org-applications', { token: owner.token });
  assert.equal(mine.body.data.applications[0].status, 'rejected');
  assert.equal(mine.body.data.applications[0].reviewNote, 'Licence could not be confirmed.');
  assert.equal((await s.ctx.call('GET', '/v1/me/organizations', { token: owner.token })).body.data.organizations.length, 0);
});

test('only admins can list or decide applications, and not their own', async () => {
  const owner = await s.newUser('orgowner');
  const sub = await s.ctx.call('POST', '/v1/org/applications', { token: owner.token, body: application() });
  const url = `/v1/admin/organization-applications/${sub.body.data.applicationId}`;
  assert.equal((await s.ctx.call('GET', '/v1/admin/organization-applications', { token: s.verifier.token })).status, 403);
  assert.equal((await s.ctx.call('POST', url, { token: owner.token, body: { decision: 'approve' } })).status, 403);
  assert.equal((await s.ctx.call('POST', url, { token: s.verifier.token, body: { decision: 'approve' } })).status, 403);

  const own = await s.ctx.call('POST', '/v1/org/applications', { token: s.admin.token, body: application() });
  const self = await s.ctx.call('POST', `/v1/admin/organization-applications/${own.body.data.applicationId}`,
    { token: s.admin.token, body: { decision: 'approve' } });
  assert.equal(self.status, 403);
});

test('applications are validated and duplicates are refused', async () => {
  const owner = await s.newUser('orgowner');
  assert.equal((await s.ctx.call('POST', '/v1/org/applications', { token: owner.token, body: application({ organizationType: 'bank' }) })).status, 400);
  assert.equal((await s.ctx.call('POST', '/v1/org/applications', { token: owner.token, body: application({ evidenceNote: 'short' }) })).status, 400);
  assert.equal((await s.ctx.call('POST', '/v1/org/applications', { token: owner.token, body: application({ cityCode: 'NOWHERE' }) })).status, 400);
  assert.equal((await s.ctx.call('POST', '/v1/org/applications', { body: application() })).status, 401);
  const body = application({ displayName: 'Same Name Hotel' });
  assert.equal((await s.ctx.call('POST', '/v1/org/applications', { token: owner.token, body })).status, 201);
  assert.equal((await s.ctx.call('POST', '/v1/org/applications', { token: owner.token, body })).status, 409);
});
