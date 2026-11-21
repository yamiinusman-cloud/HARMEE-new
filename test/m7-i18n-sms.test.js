import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { setup } from './fixtures.js';
import { LOCALES, signInText, redactCode, SIGN_IN_SMS } from '../src/i18n/index.js';

let s;
let sms;          // fake SMS provider
let smsRequests;  // what it received
let smsStatus;    // what it answers with
const savedEnv = {};

const setEnv = (k, v) => { if (!(k in savedEnv)) savedEnv[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; };

before(async () => {
  smsRequests = [];
  smsStatus = 200;
  sms = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      smsRequests.push({ headers: req.headers, body: JSON.parse(body || '{}') });
      res.writeHead(smsStatus, { 'content-type': 'application/json' });
      res.end('{}');
    });
  });
  await new Promise((r) => sms.listen(0, '127.0.0.1', r));
  setEnv('SMS_HTTP_URL', `http://127.0.0.1:${sms.address().port}/send`);
  setEnv('SMS_API_KEY', 'test-key-not-real');
  setEnv('AUTH_DEV_CODES', undefined);
  setEnv('SMS_PROVIDER', 'http');
  s = await setup();
});

after(async () => {
  await s.ctx.close();
  await new Promise((r) => sms.close(r));
  for (const [k, v] of Object.entries(savedEnv)) setEnv(k, v);
});

const phone = () => `+2519${String(Math.floor(10000000 + Math.random() * 89999999))}`;

test('five languages are supported and each has sign-in text containing the code', () => {
  assert.deepEqual(LOCALES, ['en', 'am', 'om', 'ti', 'so']);
  for (const l of LOCALES) {
    assert.ok(SIGN_IN_SMS[l], l);
    assert.match(signInText(l, '123456'), /123456/, l);
  }
  const texts = new Set(LOCALES.map((l) => signInText(l, '000000')));
  assert.equal(texts.size, LOCALES.length, 'each language has its own text');
});

test('the stored message never contains the code', () => {
  assert.equal(redactCode('Code 123456 here', '123456'), 'Code •••••• here');
});

test('sign-up accepts each supported language and refuses others', async () => {
  for (const locale of LOCALES) {
    const res = await s.ctx.call('POST', '/v1/auth/signup', { body: {
      displayName: `Lang ${locale}`, email: `lang-${locale}-${Date.now()}@example.test`, preferredLocale: locale,
      registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
    assert.equal(res.status, 201, locale);
    assert.equal(res.body.data.user.locale, locale);
  }
  const bad = await s.ctx.call('POST', '/v1/auth/signup', { body: {
    displayName: 'French', email: `fr-${Date.now()}@example.test`, preferredLocale: 'fr',
    registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
  assert.equal(bad.status, 400);
});

test('a signed-in user can change language; unsupported values are refused', async () => {
  const user = await s.newUser('switcher');
  const ok = await s.ctx.call('PUT', '/v1/me/preferences', { token: user.token, body: { locale: 'om' } });
  assert.equal(ok.status, 200);
  assert.equal((await s.ctx.call('GET', '/v1/me', { token: user.token })).body.data.locale, 'om');
  const bad = await s.ctx.call('PUT', '/v1/me/preferences', { token: user.token, body: { locale: 'fr' } });
  assert.equal(bad.status, 400);
});

test('sign-in SMS goes to the provider in the user language, with the API key, and is logged redacted', async () => {
  const number = phone();
  const signup = await s.ctx.call('POST', '/v1/auth/signup', { body: {
    displayName: 'Amharic Phone', phone: number, preferredLocale: 'am',
    registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
  assert.equal(signup.status, 201);

  smsRequests.length = 0;
  const req = await s.ctx.call('POST', '/v1/auth/code', { body: { phone: number } });
  assert.equal(req.status, 202);
  assert.equal(req.body.data.devCode, undefined, 'no development code when AUTH_DEV_CODES is off');
  assert.equal(smsRequests.length, 1);
  const sent = smsRequests[0];
  assert.equal(sent.headers.authorization, 'Bearer test-key-not-real');
  assert.equal(sent.body.to, number);
  assert.equal(sent.body.locale, 'am');
  const code = sent.body.text.match(/\d{6}/)[0];
  assert.equal(sent.body.text, signInText('am', code));

  const row = s.ctx.db.prepare(`SELECT status, body_redacted, recipient_masked FROM notify_outbox
    WHERE channel = 'sms' ORDER BY created_at DESC LIMIT 1`).get();
  assert.equal(row.status, 'sent');
  assert.ok(!row.body_redacted.includes(code), 'stored body has no live code');
  assert.ok(!row.recipient_masked.includes(number.slice(4, 9)), 'recipient is masked');

  const session = await s.ctx.call('POST', '/v1/auth/session', { body: { phone: number, code } });
  assert.equal(session.status, 200, 'the code sent by SMS signs the user in');
});

test('a failed provider does not reveal whether the account exists', async () => {
  const number = phone();
  await s.ctx.call('POST', '/v1/auth/signup', { body: { displayName: 'Fail', phone: number,
    registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
  smsStatus = 500;
  try {
    const known = await s.ctx.call('POST', '/v1/auth/code', { body: { phone: number } });
    const unknown = await s.ctx.call('POST', '/v1/auth/code', { body: { phone: phone() } });
    assert.equal(known.status, 202);
    assert.deepEqual(known.body, unknown.body);
    const row = s.ctx.db.prepare(`SELECT status, error_code FROM notify_outbox WHERE status = 'failed' ORDER BY created_at DESC LIMIT 1`).get();
    assert.equal(row.error_code, 'HTTP_500');
  } finally {
    smsStatus = 200;
  }
});

test('with no provider configured, nothing is sent and the attempt is recorded', async () => {
  setEnv('SMS_PROVIDER', undefined);
  setEnv('SMS_HTTP_URL', undefined);
  const number = phone();
  await s.ctx.call('POST', '/v1/auth/signup', { body: { displayName: 'NoProvider', phone: number,
    registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
  const before = smsRequests.length;
  await s.ctx.call('POST', '/v1/auth/code', { body: { phone: number } });
  assert.equal(smsRequests.length, before);
  const row = s.ctx.db.prepare(`SELECT status FROM notify_outbox ORDER BY created_at DESC LIMIT 1`).get();
  assert.equal(row.status, 'no_provider');
  setEnv('SMS_PROVIDER', 'http');
  setEnv('SMS_HTTP_URL', `http://127.0.0.1:${sms.address().port}/send`);
});

test('email codes have no provider in this build and are recorded as no_provider', async () => {
  const email = `mail-${Date.now()}@example.test`;
  await s.ctx.call('POST', '/v1/auth/signup', { body: { displayName: 'Mail', email,
    registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
  await s.ctx.call('POST', '/v1/auth/code', { body: { email } });
  const row = s.ctx.db.prepare(`SELECT status, channel, recipient_masked FROM notify_outbox WHERE channel = 'email' ORDER BY created_at DESC LIMIT 1`).get();
  assert.equal(row.status, 'no_provider');
  assert.ok(!row.recipient_masked.startsWith(email.split('@')[0]), 'email is masked');
});

test('development mode returns the code and records dev_not_sent', async () => {
  setEnv('AUTH_DEV_CODES', 'true');
  setEnv('SMS_PROVIDER', 'outbox');
  try {
    const number = phone();
    await s.ctx.call('POST', '/v1/auth/signup', { body: { displayName: 'Dev', phone: number,
      registration: { regionCode: 'REGION_A', cityCode: 'CITY_A' } } });
    const req = await s.ctx.call('POST', '/v1/auth/code', { body: { phone: number } });
    assert.match(req.body.data.devCode, /^\d{6}$/);
    const row = s.ctx.db.prepare(`SELECT status FROM notify_outbox ORDER BY created_at DESC LIMIT 1`).get();
    assert.equal(row.status, 'dev_not_sent');
  } finally {
    setEnv('AUTH_DEV_CODES', undefined);
    setEnv('SMS_PROVIDER', 'http');
  }
});
