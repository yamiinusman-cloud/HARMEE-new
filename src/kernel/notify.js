import { randomUUID } from 'node:crypto';
import { nowIso } from './time.js';
import { signInText, redactCode } from '../i18n/index.js';

// Delivery of one-time codes. Provider is chosen by SMS_PROVIDER:
//   none  (default) nothing is sent; the attempt is recorded as no_provider
//   http  POST JSON to SMS_HTTP_URL with optional Bearer SMS_API_KEY (adapt to the chosen provider)
// Email has no provider in this build and is recorded as no_provider.
// The outbox never stores a live code. Development mode (AUTH_DEV_CODES=true) returns the code
// to the caller instead. Never enable it in production.

const maskPhone = (value) => (value.length > 4 ? `${'•'.repeat(value.length - 3)}${value.slice(-3)}` : '•••');
const maskEmail = (value) => value.replace(/^(.).*(@.*)$/, '$1•••$2');

async function sendHttp(to, text, locale, reference) {
  const url = process.env.SMS_HTTP_URL;
  if (!url) return { status: 'failed', errorCode: 'NO_URL' };
  const headers = { 'content-type': 'application/json' };
  if (process.env.SMS_API_KEY) headers.authorization = `Bearer ${process.env.SMS_API_KEY}`;
  try {
    const res = await fetch(url, {
      method: 'POST', headers, signal: AbortSignal.timeout(8000),
      body: JSON.stringify({ to, text, locale, reference }),
    });
    return res.ok ? { status: 'sent' } : { status: 'failed', errorCode: `HTTP_${res.status}` };
  } catch (err) {
    return { status: 'failed', errorCode: err.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK' };
  }
}

export async function deliverCode(db, { contact, code, locale }) {
  const text = signInText(locale, code);
  const channel = contact.type === 'phone' ? 'sms' : 'email';
  const provider = process.env.SMS_PROVIDER ?? 'none';
  const reference = randomUUID();
  let outcome;
  if (channel === 'email' || provider === 'none') outcome = { status: 'no_provider' };
  else if (provider === 'http') outcome = await sendHttp(contact.value, text, locale, reference);
  else if (provider === 'outbox') outcome = { status: 'dev_not_sent' };
  else outcome = { status: 'failed', errorCode: 'UNKNOWN_PROVIDER' };

  db.prepare(`INSERT INTO notify_outbox
    (outbox_id, channel, recipient_masked, locale, body_redacted, status, error_code, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(reference, channel,
    channel === 'sms' ? maskPhone(contact.value) : maskEmail(contact.value),
    locale, redactCode(text, code), outcome.status, outcome.errorCode ?? null, nowIso());

  if (process.env.AUTH_DEV_CODES === 'true') return { status: outcome.status, devCode: code };
  return { status: outcome.status };
}
