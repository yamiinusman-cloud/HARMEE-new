import { randomUUID } from 'node:crypto';
import { AppError, conflict, notAllowed, validation } from '../kernel/errors.js';
import { recordAudit } from '../kernel/audit.js';
import { issueSession, revokeUserSessions } from '../kernel/auth.js';
import { withTransaction } from '../db/connection.js';
import { nowIso } from '../kernel/time.js';

// Consent purposes and locales are configuration; both are open decisions (SRS 16, A8).
export const CONSENT_PURPOSES = [
  'directory_personalization',
  'mini_app_data_sharing',
  'notifications',
  'registration_service_address',
];
export const CONSENT_DECISIONS = ['granted', 'denied', 'revoked'];
export { LOCALES } from '../i18n/index.js';
import { LOCALES } from '../i18n/index.js';
export const DEFAULT_OFFLINE_CAP_BYTES = 1610612736; // 1.5 GiB, DDD 6.4

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+[1-9]\d{6,14}$/;

// ---------- validation helpers ----------

function optionalString(value, field, max) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) {
    throw validation(`${field} must be a non-empty string up to ${max} characters.`, field);
  }
  return value.trim();
}

function requiredString(value, field, max) {
  const v = optionalString(value, field, max);
  if (v === null) throw validation(`${field} is required.`, field);
  return v;
}

function parseContact(body) {
  const email = optionalString(body.email, 'email', 254);
  const phone = optionalString(body.phone, 'phone', 20);
  if (email === null && phone === null) {
    throw validation('Provide an email address or a phone number.');
  }
  if (email !== null && !EMAIL.test(email)) throw validation('email is not valid.', 'email');
  if (phone !== null && !PHONE.test(phone)) throw validation('phone must be in E.164 format.', 'phone');
  return { email: email === null ? null : email.toLowerCase(), phone };
}

function parseLocale(value) {
  if (value === undefined || value === null) return null;
  if (!LOCALES.includes(value)) throw validation(`preferredLocale must be one of: ${LOCALES.join(', ')}.`, 'preferredLocale');
  return value;
}

function parseConsent(item) {
  if (!item || typeof item !== 'object') throw validation('Each consent must be an object.', 'consents');
  if (!CONSENT_PURPOSES.includes(item.purpose)) throw validation(`Unknown consent purpose: ${item.purpose}.`, 'purpose');
  if (!CONSENT_DECISIONS.includes(item.decision)) throw validation('decision must be granted, denied, or revoked.', 'decision');
  return {
    purpose: item.purpose,
    policyVersion: requiredString(item.policyVersion, 'policyVersion', 60),
    decision: item.decision,
  };
}

// Resolves codes to IDs and enforces the region > city > subcity > kebele hierarchy.
export function resolveAddress(db, input, field = 'registration') {
  if (!input || typeof input !== 'object') throw validation(`${field} address is required.`, field);

  const regionCode = requiredString(input.regionCode, 'regionCode', 40);
  const cityCode = requiredString(input.cityCode, 'cityCode', 40);
  const subcityCode = optionalString(input.subcityCode, 'subcityCode', 40);
  const kebeleCode = optionalString(input.kebeleCode, 'kebeleCode', 40);
  const landmark = optionalString(input.landmark, 'landmark', 300);

  const region = db.prepare('SELECT region_id FROM ref_regions WHERE code = ? AND is_active = 1').get(regionCode);
  if (!region) throw validation('Unknown region.', 'regionCode');

  const city = db.prepare('SELECT city_id, region_id FROM ref_cities WHERE code = ? AND is_active = 1').get(cityCode);
  if (!city || city.region_id !== region.region_id) {
    throw validation('City is unknown or does not belong to the region.', 'cityCode');
  }

  let subcityId = null;
  if (subcityCode !== null) {
    const sub = db.prepare('SELECT subcity_id FROM ref_subcities WHERE code = ? AND city_id = ? AND is_active = 1')
      .get(subcityCode, city.city_id);
    if (!sub) throw validation('Subcity is unknown or does not belong to the city.', 'subcityCode');
    subcityId = sub.subcity_id;
  }

  let kebeleId = null;
  if (kebeleCode !== null) {
    if (subcityId === null) throw validation('kebeleCode requires subcityCode.', 'kebeleCode');
    const kebele = db.prepare('SELECT kebele_id FROM ref_kebeles WHERE code = ? AND subcity_id = ? AND is_active = 1')
      .get(kebeleCode, subcityId);
    if (!kebele) throw validation('Kebele is unknown or does not belong to the subcity.', 'kebeleCode');
    kebeleId = kebele.kebele_id;
  }

  return { regionId: region.region_id, cityId: city.city_id, subcityId, kebeleId, landmark };
}

function requireActiveUser(db, userId) {
  const row = db.prepare('SELECT account_status FROM iam_user_accounts WHERE user_id = ?').get(userId);
  if (!row || row.account_status !== 'active') {
    throw notAllowed('ACCOUNT_NOT_ACTIVE', 'This account is not active.');
  }
}

function mapConstraintError(err) {
  if (/UNIQUE constraint failed/.test(err.message)) {
    return conflict('CONFLICT', 'A record with these details already exists.');
  }
  return err;
}

// ---------- reads ----------

export function readProfile(db, userId) {
  const user = db.prepare(`
    SELECT user_id, display_name, email, phone_e164, account_status, preferred_locale
    FROM iam_user_accounts WHERE user_id = ?
  `).get(userId);
  if (!user) return null;

  const pref = db.prepare(`
    SELECT c.code, c.name FROM personal_user_preferences p
    JOIN ref_cities c ON c.city_id = p.default_city_id
    WHERE p.user_id = ?
  `).get(userId);

  const rows = db.prepare(`
    SELECT a.address_type, r.code AS region_code, c.code AS city_code, s.code AS subcity_code,
           k.code AS kebele_code, a.landmark, a.valid_from
    FROM personal_user_addresses a
    JOIN ref_regions r ON r.region_id = a.region_id
    JOIN ref_cities c ON c.city_id = a.city_id
    LEFT JOIN ref_subcities s ON s.subcity_id = a.subcity_id
    LEFT JOIN ref_kebeles k ON k.kebele_id = a.kebele_id
    WHERE a.user_id = ? AND a.is_active = 1
  `).all(userId);

  const addresses = { registration: null, current: null };
  for (const r of rows) {
    addresses[r.address_type] = {
      regionCode: r.region_code,
      cityCode: r.city_code,
      subcityCode: r.subcity_code,
      kebeleCode: r.kebele_code,
      landmark: r.landmark,
      validFrom: r.valid_from,
    };
  }

  const roles = db.prepare(`SELECT role FROM iam_role_assignments WHERE user_id = ? AND revoked_at IS NULL ORDER BY role`)
    .all(userId).map((r) => r.role);
  return {
    userId: user.user_id,
    roles,
    displayName: user.display_name,
    email: user.email,
    phone: user.phone_e164,
    locale: user.preferred_locale,
    accountStatus: user.account_status,
    defaultCity: pref ? { code: pref.code, name: pref.name } : null,
    addresses,
  };
}

// ---------- commands ----------

export function signup(db, body, requestId) {
  const displayName = requiredString(body.displayName, 'displayName', 160);
  const contact = parseContact(body);
  const locale = parseLocale(body.preferredLocale);
  const consents = Array.isArray(body.consents) ? body.consents.map(parseConsent) : [];
  const address = resolveAddress(db, body.registration);

  if (contact.email && db.prepare('SELECT 1 FROM iam_user_accounts WHERE lower(email) = ?').get(contact.email)) {
    throw conflict('EMAIL_IN_USE', 'An account with this email already exists.');
  }
  if (contact.phone && db.prepare('SELECT 1 FROM iam_user_accounts WHERE phone_e164 = ?').get(contact.phone)) {
    throw conflict('PHONE_IN_USE', 'An account with this phone number already exists.');
  }

  const userId = randomUUID();
  const ts = nowIso();
  let token;
  try {
    withTransaction(db, () => {
      db.prepare(`INSERT INTO iam_user_accounts
        (user_id, display_name, email, phone_e164, account_status, preferred_locale, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'active', ?, ?, ?)`)
        .run(userId, displayName, contact.email, contact.phone, locale, ts, ts);

      db.prepare(`INSERT INTO personal_user_addresses
        (address_id, user_id, address_type, region_id, city_id, subcity_id, kebele_id, landmark,
         is_active, valid_from, created_at, updated_at)
        VALUES (?, ?, 'registration', ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
        .run(randomUUID(), userId, address.regionId, address.cityId, address.subcityId,
          address.kebeleId, address.landmark, ts, ts, ts);

      // Initial default city comes from the sign-up city (FR-M1-007).
      db.prepare(`INSERT INTO personal_user_preferences
        (user_id, default_city_id, preferred_locale, offline_storage_cap_bytes, updated_at)
        VALUES (?, ?, ?, ?, ?)`)
        .run(userId, address.cityId, locale, DEFAULT_OFFLINE_CAP_BYTES, ts);

      db.prepare(`INSERT INTO personal_default_city_events
        (event_id, user_id, old_city_id, new_city_id, changed_at, change_source, request_id)
        VALUES (?, ?, NULL, ?, ?, 'signup', ?)`)
        .run(randomUUID(), userId, address.cityId, ts, requestId);

      for (const c of consents) {
        db.prepare(`INSERT INTO personal_consent_records
          (consent_record_id, user_id, purpose_code, policy_version, decision, decided_at, source)
          VALUES (?, ?, ?, ?, ?, ?, 'signup')`)
          .run(randomUUID(), userId, c.purpose, c.policyVersion, c.decision, ts);
      }

      recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId,
        action: 'account.created', entity: 'user', requestId });

      token = issueSession(db, userId);
    });
  } catch (err) {
    throw mapConstraintError(err);
  }

  return { status: 201, body: { user: readProfile(db, userId), token } };
}

export function getProfile(db, userId, requestId) {
  const profile = readProfile(db, userId);
  recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId,
    action: 'personal.read', entity: 'profile', requestId });
  return { status: 200, body: profile };
}

export function updateAddress(db, userId, body, requestId) {
  requireActiveUser(db, userId);
  const addressType = body.addressType;
  if (!['registration', 'current'].includes(addressType)) {
    throw validation('addressType must be registration or current.', 'addressType');
  }
  const address = resolveAddress(db, body);
  const ts = nowIso();

  withTransaction(db, () => {
    // Retire the active row for this type and insert a new one, keeping history.
    db.prepare(`UPDATE personal_user_addresses SET is_active = 0, valid_to = ?, updated_at = ?
                WHERE user_id = ? AND address_type = ? AND is_active = 1`)
      .run(ts, ts, userId, addressType);
    db.prepare(`INSERT INTO personal_user_addresses
      (address_id, user_id, address_type, region_id, city_id, subcity_id, kebele_id, landmark,
       is_active, valid_from, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
      .run(randomUUID(), userId, addressType, address.regionId, address.cityId, address.subcityId,
        address.kebeleId, address.landmark, ts, ts, ts);
    // Updating an address never changes the default city; that is a separate action.
    recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId,
      action: 'address.updated', entity: addressType, requestId });
  });

  return { status: 200, body: readProfile(db, userId) };
}

export function setDefaultCity(db, userId, body, requestId) {
  requireActiveUser(db, userId);
  const cityCode = requiredString(body.cityCode, 'cityCode', 40);
  const city = db.prepare('SELECT city_id, code, name FROM ref_cities WHERE code = ? AND is_active = 1').get(cityCode);
  if (!city) throw validation('Unknown city.', 'cityCode');

  const current = db.prepare('SELECT default_city_id FROM personal_user_preferences WHERE user_id = ?').get(userId);
  const defaultCity = { code: city.code, name: city.name };
  if (current && current.default_city_id === city.city_id) {
    return { status: 200, body: { changed: false, defaultCity } };
  }

  const ts = nowIso();
  withTransaction(db, () => {
    db.prepare('UPDATE personal_user_preferences SET default_city_id = ?, updated_at = ? WHERE user_id = ?')
      .run(city.city_id, ts, userId);
    db.prepare(`INSERT INTO personal_default_city_events
      (event_id, user_id, old_city_id, new_city_id, changed_at, change_source, request_id)
      VALUES (?, ?, ?, ?, ?, 'user', ?)`)
      .run(randomUUID(), userId, current ? current.default_city_id : null, city.city_id, ts, requestId);
    recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId,
      action: 'default_city.changed', entity: 'preferences', requestId });
  });

  return { status: 200, body: { changed: true, defaultCity } };
}

export function getConsents(db, userId) {
  const rows = db.prepare(`
    SELECT purpose_code, policy_version, decision, decided_at
    FROM personal_consent_records WHERE user_id = ? ORDER BY decided_at, rowid
  `).all(userId);
  const latest = new Map();
  for (const r of rows) {
    latest.set(r.purpose_code, { purpose: r.purpose_code, policyVersion: r.policy_version,
      decision: r.decision, decidedAt: r.decided_at });
  }
  return { status: 200, body: { consents: [...latest.values()] } };
}

// Consent records are append-only. The current state is the latest decision per purpose.
export function recordConsent(db, userId, body, requestId) {
  requireActiveUser(db, userId);
  const c = parseConsent(body);
  const ts = nowIso();
  db.prepare(`INSERT INTO personal_consent_records
    (consent_record_id, user_id, purpose_code, policy_version, decision, decided_at, source)
    VALUES (?, ?, ?, ?, ?, ?, 'user')`)
    .run(randomUUID(), userId, c.purpose, c.policyVersion, c.decision, ts);
  recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId,
    action: 'consent.recorded', entity: c.purpose, detail: { decision: c.decision, policyVersion: c.policyVersion }, requestId });
  return { status: 201, body: { purpose: c.purpose, decision: c.decision, decidedAt: ts } };
}

// Used by other modules before processing that relies on consent (FR-M1-021).
export function hasConsent(db, userId, purpose) {
  const row = db.prepare(`SELECT decision FROM personal_consent_records
    WHERE user_id = ? AND purpose_code = ? ORDER BY decided_at DESC, rowid DESC LIMIT 1`)
    .get(userId, purpose);
  return !!row && row.decision === 'granted';
}

export function requestExport(db, userId, requestId) {
  requireActiveUser(db, userId);
  const id = randomUUID();
  const ts = nowIso();
  db.prepare(`INSERT INTO personal_data_subject_requests (request_id, user_id, request_type, status, created_at)
              VALUES (?, ?, 'export', 'received', ?)`).run(id, userId, ts);
  recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId,
    action: 'dsr.export_requested', entity: 'data_subject_request', requestId });
  return { status: 202, body: { requestId: id, type: 'export', status: 'received' } };
}

// Deletion marks the account and revokes sessions. Physical deletion follows the
// legal retention policy (A12) and is not performed here.
export function requestDeletion(db, userId, requestId) {
  requireActiveUser(db, userId);
  const id = randomUUID();
  const ts = nowIso();
  withTransaction(db, () => {
    db.prepare(`INSERT INTO personal_data_subject_requests (request_id, user_id, request_type, status, created_at)
                VALUES (?, ?, 'deletion', 'received', ?)`).run(id, userId, ts);
    db.prepare(`UPDATE iam_user_accounts SET account_status = 'deletion_pending', updated_at = ? WHERE user_id = ?`)
      .run(ts, userId);
    revokeUserSessions(db, userId);
    recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId,
      action: 'dsr.deletion_requested', entity: 'data_subject_request', requestId });
  });
  return { status: 202, body: { requestId: id, type: 'deletion', status: 'received' } };
}

// Language preference for the interface and messages (SRS NFR-8).
export function setPreferences(db, userId, body, requestId) {
  requireActiveUser(db, userId);
  if (!LOCALES.includes(body.locale)) throw validation(`locale must be one of: ${LOCALES.join(', ')}.`, 'locale');
  const ts = nowIso();
  withTransaction(db, () => {
    db.prepare('UPDATE iam_user_accounts SET preferred_locale = ?, updated_at = ? WHERE user_id = ?').run(body.locale, ts, userId);
    db.prepare('UPDATE personal_user_preferences SET preferred_locale = ?, updated_at = ? WHERE user_id = ?').run(body.locale, ts, userId);
    recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId, action: 'preferences.locale_changed',
      entity: 'preferences', detail: { locale: body.locale }, requestId });
  });
  return { status: 200, body: { locale: body.locale } };
}

// Read-only accessor for other modules (M2 search uses the user's default city). SAD 5.1.
export function getDefaultCityId(db, userId) {
  const row = db.prepare('SELECT default_city_id FROM personal_user_preferences WHERE user_id = ?').get(userId);
  return row ? row.default_city_id : null;
}
