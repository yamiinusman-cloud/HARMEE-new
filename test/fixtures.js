import assert from 'node:assert/strict';
import { startTestServer, validSignup } from './helpers.js';
import { grantRole } from '../src/kernel/rbac.js';

let counter = 0;
const unique = () => `${Date.now().toString(36)}${(counter += 1)}`;

// Builds a running server with an admin, verifier, reviewer, and citizen.
export async function setup() {
  const ctx = await startTestServer();
  const newUser = async (label, overrides = {}) => {
    const res = await ctx.call('POST', '/v1/auth/signup', {
      body: validSignup({ displayName: label, email: `${label}-${unique()}@example.test`, ...overrides }),
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return { token: res.body.data.token, userId: res.body.data.user.userId };
  };
  const admin = await newUser('admin');
  const verifier = await newUser('verifier');
  const reviewer = await newUser('reviewer');
  const citizen = await newUser('citizen');
  grantRole(ctx.db, admin.userId, 'admin');
  grantRole(ctx.db, verifier.userId, 'verifier');
  grantRole(ctx.db, reviewer.userId, 'reviewer');

  const createOrg = async () => {
    const res = await ctx.call('POST', '/v1/admin/organizations', {
      token: admin.token, body: { displayName: `Org ${unique()}`, organizationType: 'health_facility' },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.data.organizationId;
  };

  const createRecord = async (orgId, { cityCode = 'CITY_A', details = {} } = {}) => {
    const res = await ctx.call('POST', `/v1/admin/organizations/${orgId}/records`, {
      token: admin.token,
      body: { recordName: `Place ${unique()}`, categoryCode: 'HEALTH_FACILITY', cityCode, details },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return res.body.data.recordId;
  };

  const verify = (recordId, extra = {}) => ctx.call('POST', `/v1/verify/records/${recordId}`, {
    token: verifier.token,
    body: { outcome: 'verified', evidenceSummary: 'Visited the site and confirmed details.', sourceType: 'verifier_visit', ...extra },
  });

  const publishedRecord = async (orgId, opts) => {
    const id = await createRecord(orgId, opts);
    const v = await verify(id);
    assert.equal(v.status, 200, JSON.stringify(v.body));
    return id;
  };

  const makeEditor = async (orgId, recordId) => {
    const editor = await newUser('editor');
    const claim = await ctx.call('POST', '/v1/directory/claims', {
      token: editor.token, body: { recordId, evidenceNote: 'Official letter from the clinic director.' },
    });
    assert.equal(claim.status, 201, JSON.stringify(claim.body));
    const d = await ctx.call('POST', `/v1/verify/claims/${claim.body.data.claimId}`, {
      token: verifier.token, body: { decision: 'approve' },
    });
    assert.equal(d.status, 200, JSON.stringify(d.body));
    return editor;
  };

  return { ctx, admin, verifier, reviewer, citizen, newUser, createOrg, createRecord, verify, publishedRecord, makeEditor };
}
