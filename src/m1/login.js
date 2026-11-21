import { createHash, randomInt, randomUUID } from 'node:crypto';
import { AppError, validation } from '../kernel/errors.js';
import { recordAudit } from '../kernel/audit.js';
import { issueSession } from '../kernel/auth.js';
import { nowIso } from '../kernel/time.js';
import { deliverCode } from '../kernel/notify.js';
import { LOCALES } from '../i18n/index.js';
import { readProfile } from './identity.js';

const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_HOUR = 3;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+[1-9]\d{6,14}$/;

const hashCode = (contact, code) => createHash('sha256').update(`${contact}:${code}`).digest('hex');

function parseContact(body) {
  if (typeof body.email === 'string' && EMAIL.test(body.email.trim())) {
    return { type: 'email', value: body.email.trim().toLowerCase() };
  }
  if (typeof body.phone === 'string' && PHONE.test(body.phone.trim())) {
    return { type: 'phone', value: body.phone.trim() };
  }
  throw validation('Enter a valid email address or phone number.');
}

function findActiveUser(db, contact) {
  return contact.type === 'email'
    ? db.prepare(`SELECT user_id FROM iam_user_accounts WHERE lower(email) = ? AND account_status = 'active'`).get(contact.value)
    : db.prepare(`SELECT user_id FROM iam_user_accounts WHERE phone_e164 = ? AND account_status = 'active'`).get(contact.value);
}

// Always answers the same way whether or not the account exists, so the endpoint
// cannot be used to discover registered contacts.
export async function requestCode(db, body) {
  const contact = parseContact(body);
  const user = findActiveUser(db, contact);
  const response = { status: 202, body: { status: 'sent', expiresInMinutes: CODE_TTL_MINUTES } };
  if (!user) return response;

  const recent = db.prepare(`SELECT COUNT(*) AS n FROM iam_login_codes WHERE contact = ? AND created_at > ?`)
    .get(contact.value, new Date(Date.now() - 3600_000).toISOString()).n;
  if (recent >= MAX_CODES_PER_HOUR) {
    throw new AppError(429, 'TOO_MANY_REQUESTS', 'Too many codes requested. Try again later.');
  }

  const code = String(randomInt(0, 1000000)).padStart(6, '0');
  const ts = nowIso();
  db.prepare(`INSERT INTO iam_login_codes (code_id, contact, contact_type, code_hash, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(randomUUID(), contact.value, contact.type, hashCode(contact.value, code),
    ts, new Date(Date.now() + CODE_TTL_MINUTES * 60_000).toISOString());

  const pref = db.prepare('SELECT preferred_locale FROM iam_user_accounts WHERE user_id = ?').get(user.user_id);
  const locale = pref && LOCALES.includes(pref.preferred_locale) ? pref.preferred_locale : 'en';
  const delivery = await deliverCode(db, { contact, code, locale });
  if (delivery.devCode) response.body.devCode = delivery.devCode;
  return response;
}

export function verifyCode(db, body, requestId) {
  const contact = parseContact(body);
  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (!/^\d{6}$/.test(code)) throw validation('Enter the 6-digit code.', 'code');

  const row = db.prepare(`SELECT * FROM iam_login_codes WHERE contact = ? AND consumed_at IS NULL
    AND expires_at > ? ORDER BY created_at DESC LIMIT 1`).get(contact.value, nowIso());
  if (!row) throw new AppError(401, 'INVALID_CODE', 'That code is not valid. Request a new one.');
  if (row.attempts >= MAX_ATTEMPTS) throw new AppError(401, 'CODE_LOCKED', 'Too many wrong attempts. Request a new code.');

  db.prepare('UPDATE iam_login_codes SET attempts = attempts + 1 WHERE code_id = ?').run(row.code_id);
  if (hashCode(contact.value, code) !== row.code_hash) {
    throw new AppError(401, 'INVALID_CODE', 'That code is not correct.');
  }
  db.prepare('UPDATE iam_login_codes SET consumed_at = ? WHERE code_id = ?').run(nowIso(), row.code_id);

  const user = findActiveUser(db, contact);
  if (!user) throw new AppError(401, 'INVALID_CODE', 'That code is not valid.');
  const token = issueSession(db, user.user_id);
  recordAudit(db, { actorId: user.user_id, actorType: 'citizen', subjectUserId: user.user_id,
    action: 'auth.signed_in', entity: 'session', requestId });
  return { status: 200, body: { token, user: readProfile(db, user.user_id) } };
}
