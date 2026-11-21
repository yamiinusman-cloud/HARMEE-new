import { randomUUID } from 'node:crypto';
import { nowIso } from '../kernel/time.js';
import { snapshotOf } from './read.js';
import { logChange } from '../kernel/changelog.js';

// Write helpers. These do NOT open transactions; callers wrap them in withTransaction.

export function writeChanges(db, recordId, changes) {
  const columns = {
    recordName: 'record_name', streetAddress: 'street_address', landmark: 'landmark',
    publicPhone: 'public_phone', publicEmail: 'public_email', websiteUrl: 'website_url',
  };
  const sets = [];
  const params = [];
  for (const [key, column] of Object.entries(columns)) {
    if (key in changes) {
      sets.push(`${column} = ?`);
      params.push(changes[key]);
    }
  }
  if ('location' in changes) {
    const loc = changes.location;
    sets.push('latitude = ?', 'longitude = ?', 'location_quality = ?');
    params.push(loc ? loc.latitude : null, loc ? loc.longitude : null, loc ? loc.quality : 'unknown');
  }
  if (sets.length > 0) {
    db.prepare(`UPDATE directory_records SET ${sets.join(', ')}, updated_at = ? WHERE record_id = ?`)
      .run(...params, nowIso(), recordId);
  }

  if ('openingHours' in changes) {
    db.prepare('DELETE FROM directory_opening_hours WHERE record_id = ?').run(recordId);
    for (const h of changes.openingHours) {
      db.prepare(`INSERT INTO directory_opening_hours
        (opening_hours_id, record_id, day_of_week, is_closed, opens_at, closes_at)
        VALUES (?, ?, ?, ?, ?, ?)`).run(randomUUID(), recordId, h.day, h.isClosed ? 1 : 0,
        h.isClosed ? null : h.opens, h.isClosed ? null : h.closes);
    }
  }

  if ('services' in changes) {
    db.prepare('DELETE FROM directory_services WHERE record_id = ?').run(recordId);
    const ts = nowIso();
    for (const s of changes.services) {
      db.prepare(`INSERT INTO directory_services
        (service_id, record_id, service_name, description, availability_note, required_documents_note,
         is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`).run(randomUUID(), recordId, s.name, s.description,
        s.availabilityNote, s.requiredDocumentsNote, ts, ts);
    }
  }
}

export function insertVersion(db, recordId, reason, actorId) {
  const { version_number: version } = db.prepare(
    'SELECT version_number FROM directory_records WHERE record_id = ?').get(recordId);
  db.prepare(`INSERT INTO directory_record_versions
    (record_version_id, record_id, version_number, snapshot, change_reason, changed_by_user_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), recordId, version,
    JSON.stringify(snapshotOf(db, recordId)), reason, actorId, nowIso());
}

// Applies a change set as a new version. Caller must hold a transaction.
export function applyChanges(db, recordId, changes, actorId, reason) {
  writeChanges(db, recordId, changes);
  db.prepare('UPDATE directory_records SET version_number = version_number + 1, updated_at = ? WHERE record_id = ?')
    .run(nowIso(), recordId);
  insertVersion(db, recordId, reason, actorId);
  logChange(db, 'directory_record', recordId);
}
