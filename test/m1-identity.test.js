import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, validSignup } from './helpers.js';

let ctx;
before(async () => { ctx = await startTestServer(); });
after(async () => { await ctx.close(); });

async function createUser(overrides) {
  const body = validSignup(overrides);
  const res = await ctx.call('POST', '/v1/auth/signup', { body });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: res.body.data.token, user: res.body.data.user, body };
}

test('signup creates an account, sets default city from sign-up city, and returns a session', async () => {
  const { token, user } = await createUser();
  assert.ok(token.length > 20);
  assert.equal(user.defaultCity.code, 'CITY_A');
  assert.equal(user.addresses.registration.cityCode, 'CITY_A');
  assert.equal(user.addresses.current, null);

  const me = await ctx.call('GET', '/v1/me', { token });
  assert.equal(me.status, 200);
  assert.equal(me.body.data.defaultCity.code, 'CITY_A');
});

test('signup requires a contact method and a valid address hierarchy', async () => {
  const noContact = await ctx.call('POST', '/v1/auth/signup', {
    body: validSignup({ email: undefined }),
  });
  assert.equal(noContact.status, 400);

  const badCity = await ctx.call('POST', '/v1/auth/signup', {
    body: validSignup({ registration: { regionCode: 'REGION_A', cityCode: 'NOPE' } }),
  });
  assert.equal(badCity.status, 400);
  assert.equal(badCity.body.error.details.field, 'cityCode');

  const kebeleWithoutSubcity = await ctx.call('POST', '/v1/auth/signup', {
    body: validSignup({ registration: { regionCode: 'REGION_A', cityCode: 'CITY_A', kebeleCode: 'KEB_A1_01' } }),
  });
  assert.equal(kebeleWithoutSubcity.status, 400);
});

test('signup rejects a subcity that belongs to a different city', async () => {
  const res = await ctx.call('POST', '/v1/auth/signup', {
    body: validSignup({ registration: { regionCode: 'REGION_A', cityCode: 'CITY_B', subcityCode: 'SUB_A1' } }),
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.details.field, 'subcityCode');
});

test('duplicate email returns 409 with a stable code', async () => {
  const body = validSignup({ email: 'dup@example.test' });
  const first = await ctx.call('POST', '/v1/auth/signup', { body });
  assert.equal(first.status, 201);
  const second = await ctx.call('POST', '/v1/auth/signup', { body });
  assert.equal(second.status, 409);
  assert.equal(second.body.error.code, 'EMAIL_IN_USE');
});

test('protected endpoints reject missing and invalid sessions', async () => {
  const none = await ctx.call('GET', '/v1/me');
  assert.equal(none.status, 401);
  const bogus = await ctx.call('GET', '/v1/me', { token: 'not-a-real-token' });
  assert.equal(bogus.status, 401);
});

test('a session only exposes its own user profile', async () => {
  const a = await createUser({ displayName: 'Alice' });
  const b = await createUser({ displayName: 'Bob' });
  const meA = await ctx.call('GET', '/v1/me', { token: a.token });
  const meB = await ctx.call('GET', '/v1/me', { token: b.token });
  assert.equal(meA.body.data.displayName, 'Alice');
  assert.equal(meB.body.data.displayName, 'Bob');
  assert.notEqual(meA.body.data.userId, meB.body.data.userId);
});

test('default city change updates the value, writes a history event, and is a no-op when unchanged', async () => {
  const { token, user } = await createUser();

  const changed = await ctx.call('PUT', '/v1/me/default-city', { token, body: { cityCode: 'CITY_B' } });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.data.changed, true);
  assert.equal(changed.body.data.defaultCity.code, 'CITY_B');

  const me = await ctx.call('GET', '/v1/me', { token });
  assert.equal(me.body.data.defaultCity.code, 'CITY_B');
  // Registration area is not conflated with the default city (FR-M1-012).
  assert.equal(me.body.data.addresses.registration.cityCode, 'CITY_A');

  const unchanged = await ctx.call('PUT', '/v1/me/default-city', { token, body: { cityCode: 'CITY_B' } });
  assert.equal(unchanged.body.data.changed, false);

  const events = ctx.db.prepare(`
    SELECT change_source, new_city_id FROM personal_default_city_events
    WHERE user_id = ? ORDER BY changed_at, rowid`).all(user.userId);
  assert.deepEqual(events.map((e) => e.change_source), ['signup', 'user']);
});

test('default city rejects unknown or inactive cities', async () => {
  const { token } = await createUser();
  const res = await ctx.call('PUT', '/v1/me/default-city', { token, body: { cityCode: 'NOT_A_CITY' } });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.details.field, 'cityCode');
});

test('updating the current address retires the previous row and keeps the default city', async () => {
  const { token, user } = await createUser();
  const first = await ctx.call('PUT', '/v1/me/address', {
    token, body: { addressType: 'current', regionCode: 'REGION_A', cityCode: 'CITY_B', landmark: 'Near the market' },
  });
  assert.equal(first.status, 200);
  assert.equal(first.body.data.addresses.current.cityCode, 'CITY_B');

  await ctx.call('PUT', '/v1/me/address', {
    token, body: { addressType: 'current', regionCode: 'REGION_A', cityCode: 'CITY_A' },
  });

  const active = ctx.db.prepare(`
    SELECT COUNT(*) AS n FROM personal_user_addresses
    WHERE user_id = ? AND address_type = 'current' AND is_active = 1`).get(user.userId);
  assert.equal(active.n, 1);
  const total = ctx.db.prepare(`
    SELECT COUNT(*) AS n FROM personal_user_addresses
    WHERE user_id = ? AND address_type = 'current'`).get(user.userId);
  assert.equal(total.n, 2); // history is kept

  const me = await ctx.call('GET', '/v1/me', { token });
  assert.equal(me.body.data.addresses.current.cityCode, 'CITY_A');
  assert.equal(me.body.data.defaultCity.code, 'CITY_A');
});

test('address type must be registration or current', async () => {
  const { token } = await createUser();
  const res = await ctx.call('PUT', '/v1/me/address', {
    token, body: { addressType: 'work', regionCode: 'REGION_A', cityCode: 'CITY_A' },
  });
  assert.equal(res.status, 400);
});

test('consent is append-only; the latest decision per purpose is the current state', async () => {
  const { token, user } = await createUser();
  await ctx.call('PUT', '/v1/me/consents', {
    token, body: { purpose: 'notifications', policyVersion: '2026-11-01', decision: 'granted' },
  });
  await ctx.call('PUT', '/v1/me/consents', {
    token, body: { purpose: 'notifications', policyVersion: '2026-11-01', decision: 'revoked' },
  });

  const list = await ctx.call('GET', '/v1/me/consents', { token });
  const notif = list.body.data.consents.find((c) => c.purpose === 'directory_personalization');
  assert.equal(notif.decision, 'granted');
  const revoked = list.body.data.consents.find((c) => c.purpose === 'notifications');
  assert.equal(revoked.decision, 'revoked');

  const rows = ctx.db.prepare('SELECT COUNT(*) AS n FROM personal_consent_records WHERE user_id = ?').get(user.userId);
  assert.equal(rows.n, 3); // one signup grant plus two appended decisions
});

test('unknown consent purposes and decisions are rejected', async () => {
  const { token } = await createUser();
  const badPurpose = await ctx.call('PUT', '/v1/me/consents', {
    token, body: { purpose: 'advertising', policyVersion: 'v1', decision: 'granted' },
  });
  assert.equal(badPurpose.status, 400);
  const badDecision = await ctx.call('PUT', '/v1/me/consents', {
    token, body: { purpose: 'notifications', policyVersion: 'v1', decision: 'maybe' },
  });
  assert.equal(badDecision.status, 400);
});

test('reading the profile writes a personal.read audit event', async () => {
  const { token, user } = await createUser();
  await ctx.call('GET', '/v1/me', { token });
  const row = ctx.db.prepare(`SELECT COUNT(*) AS n FROM platform_audit_events
    WHERE subject_user_id = ? AND action = 'personal.read'`).get(user.userId);
  assert.ok(row.n >= 1);
});

test('export request returns 202 and writes a received request', async () => {
  const { token } = await createUser();
  const res = await ctx.call('POST', '/v1/me/export', { token });
  assert.equal(res.status, 202);
  assert.equal(res.body.data.status, 'received');
});

test('deletion request marks the account, revokes sessions, and blocks further use of the token', async () => {
  const { token } = await createUser();
  const res = await ctx.call('DELETE', '/v1/me', { token });
  assert.equal(res.status, 202);
  assert.equal(res.body.data.type, 'deletion');

  const after = await ctx.call('GET', '/v1/me', { token });
  assert.equal(after.status, 401);
});

test('payment-related fields are rejected before any record is created', async () => {
  const email = 'no-payments@example.test';
  const rejected = await ctx.call('POST', '/v1/auth/signup', {
    body: validSignup({ email, paymentMethod: 'mobile_money' }),
  });
  assert.equal(rejected.status, 422);
  assert.equal(rejected.body.error.code, 'PAYMENT_FIELD_NOT_ALLOWED');

  // Nothing was created, so the same email is still available.
  const retry = await ctx.call('POST', '/v1/auth/signup', { body: validSignup({ email }) });
  assert.equal(retry.status, 201);

  const audit = ctx.db.prepare(`SELECT COUNT(*) AS n FROM platform_audit_events WHERE action = 'payment_field.rejected'`).get();
  assert.ok(audit.n >= 1);
});

test('payment-related fields are rejected on address updates too', async () => {
  const { token } = await createUser();
  const res = await ctx.call('PUT', '/v1/me/address', {
    token, body: { addressType: 'current', regionCode: 'REGION_A', cityCode: 'CITY_A', card_number: '4111' },
  });
  assert.equal(res.status, 422);
});

test('unknown endpoints return 404 and malformed JSON returns 400', async () => {
  const notFound = await ctx.call('GET', '/v1/does-not-exist');
  assert.equal(notFound.status, 404);
  assert.equal(notFound.body.error.code, 'NOT_FOUND');

  const res = await fetch(`http://127.0.0.1:${ctx.port}/v1/auth/signup`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json',
  });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error.code, 'INVALID_JSON');
});
