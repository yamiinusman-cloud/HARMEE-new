import { nowIso } from '../kernel/time.js';

// Public visibility (BR-004): published and stale records are visible; stale is flagged.
export const PUBLIC_STATUSES = ['published', 'stale'];

export function effectiveStatus(row, now = nowIso()) {
  if (row.status === 'published' && row.staleness_deadline && row.staleness_deadline < now) return 'stale';
  return row.status;
}

export function readRecordCore(db, recordId) {
  return db.prepare(`
    SELECT r.*, o.organization_id AS org_id, o.display_name AS org_name, o.organization_type,
           c.code AS category_code, c.name AS category_name, c.staleness_days,
           ci.code AS city_code, ci.name AS city_name,
           s.code AS subcity_code, s.name AS subcity_name,
           k.code AS kebele_code, k.name AS kebele_name
    FROM directory_records r
    JOIN directory_organizations o ON o.organization_id = r.organization_id
    JOIN ref_categories c ON c.category_id = r.category_id
    JOIN ref_cities ci ON ci.city_id = r.city_id
    LEFT JOIN ref_subcities s ON s.subcity_id = r.subcity_id
    LEFT JOIN ref_kebeles k ON k.kebele_id = r.kebele_id
    WHERE r.record_id = ?`).get(recordId);
}

export function readDetail(db, recordId, now = nowIso()) {
  const r = readRecordCore(db, recordId);
  if (!r) return null;

  const hours = db.prepare(`
    SELECT day_of_week, is_closed, opens_at, closes_at FROM directory_opening_hours
    WHERE record_id = ? ORDER BY day_of_week`).all(recordId)
    .map((h) => ({ day: h.day_of_week, isClosed: !!h.is_closed, opens: h.opens_at, closes: h.closes_at }));

  const services = db.prepare(`
    SELECT service_name, description, availability_note, required_documents_note FROM directory_services
    WHERE record_id = ? AND is_active = 1 ORDER BY service_name, service_id`).all(recordId)
    .map((s) => ({ name: s.service_name, description: s.description,
      availabilityNote: s.availability_note, requiredDocumentsNote: s.required_documents_note }));

  const lastVerified = db.prepare(`
    SELECT source_type FROM directory_verification_events
    WHERE record_id = ? AND outcome = 'verified' ORDER BY verified_at DESC, rowid DESC LIMIT 1`).get(recordId);

  const status = effectiveStatus(r, now);
  const hasLocation = r.latitude !== null;

  return {
    recordId: r.record_id,
    version: r.version_number,
    name: r.record_name,
    organization: { id: r.org_id, name: r.org_name, type: r.organization_type },
    category: { code: r.category_code, name: r.category_name },
    city: { code: r.city_code, name: r.city_name },
    subcity: r.subcity_code ? { code: r.subcity_code, name: r.subcity_name } : null,
    kebele: r.kebele_code ? { code: r.kebele_code, name: r.kebele_name } : null,
    streetAddress: r.street_address,
    landmark: r.landmark,
    location: hasLocation ? { latitude: r.latitude, longitude: r.longitude, quality: r.location_quality } : null,
    mapPinnable: hasLocation,
    contact: { phone: r.public_phone, email: r.public_email, website: r.website_url },
    openingHours: hours,
    services,
    status: r.status,
    effectiveStatus: status,
    staleWarning: status === 'stale',
    provenance: {
      isVerified: !!r.is_verified,
      lastVerifiedAt: r.last_verified_at,
      stalenessDeadline: r.staleness_deadline,
      verificationSource: lastVerified ? lastVerified.source_type : null,
    },
  };
}

// Stable snapshot for version history: excludes time-dependent fields.
export function snapshotOf(db, recordId) {
  const d = readDetail(db, recordId);
  const { effectiveStatus: _e, staleWarning: _s, mapPinnable: _m, ...stable } = d;
  return stable;
}
