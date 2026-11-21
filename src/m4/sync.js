import { randomUUID } from 'node:crypto';
import { AppError, validation } from '../kernel/errors.js';
import { nowIso } from '../kernel/time.js';
import { getDefaultCityId, setDefaultCity } from '../m1/identity.js';
import { PUBLIC_STATUSES, readDetail } from '../m2/read.js';
import { requiredText } from '../m2/policy.js';
import { addFavorite, createNote, removeFavorite, updateNote } from './offline.js';

const MAX_CHANGES = 200;
const ENTITY_OPERATIONS = {
  favorite: ['add', 'remove'],
  note: ['create', 'update'],
  default_city: ['set'],
  directory_record: ['edit'],
};

function latestDefaultCityChange(db, userId) {
  const row = db.prepare(`SELECT changed_at FROM personal_default_city_events
    WHERE user_id = ? ORDER BY changed_at DESC, rowid DESC LIMIT 1`).get(userId);
  return row ? row.changed_at : null;
}

// Applies one client change. Each service call manages its own transaction, so
// sync changes are not wrapped in an outer transaction (setDefaultCity opens one).
function applyChange(db, userId, change, requestId) {
  const { entityType, operation, entityId, payload } = change;
  if (entityType === 'favorite') {
    if (operation === 'add') { addFavorite(db, userId, entityId); return { result: 'accepted' }; }
    removeFavorite(db, userId, entityId);
    return { result: 'accepted' };
  }
  if (entityType === 'note') {
    if (operation === 'create') {
      // Notes are always new rows. A client-side note is never merged into the directory.
      createNote(db, userId, { recordId: payload.recordId, noteText: payload.noteText });
      return { result: 'accepted' };
    }
    updateNote(db, userId, entityId, { noteText: payload.noteText });
    return { result: 'accepted' };
  }
  if (entityType === 'default_city') {
    // Latest timestamp wins (FR-M4-022). Server time is the tiebreaker when the client is not newer.
    const clientAt = Date.parse(payload.changedAt);
    const serverAt = latestDefaultCityChange(db, userId);
    if (serverAt && clientAt <= Date.parse(serverAt)) {
      return { result: 'conflict', code: 'SERVER_NEWER', serverState: { defaultCity: serverDefaultCity(db, userId) } };
    }
    setDefaultCity(db, userId, { cityCode: payload.cityCode }, requestId);
    return { result: 'accepted' };
  }
  if (entityType === 'directory_record') {
    // Server copy is authoritative (ADR-005, BR-013). Local edits must be notes.
    const detail = readDetail(db, entityId);
    return { result: 'conflict', code: 'SERVER_AUTHORITATIVE',
      serverState: detail && PUBLIC_STATUSES.includes(detail.status) ? { record: detail } : null };
  }
  throw new AppError(400, 'UNSUPPORTED_ENTITY', 'Unsupported entity type.');
}

function serverDefaultCity(db, userId) {
  const id = getDefaultCityId(db, userId);
  if (!id) return null;
  const c = db.prepare('SELECT code, name FROM ref_cities WHERE city_id = ?').get(id);
  return { code: c.code, name: c.name };
}

function validateChange(c) {
  if (!c || typeof c !== 'object') throw validation('Each change must be an object.', 'changes');
  const clientChangeId = requiredText(c.clientChangeId, 'clientChangeId', 100, 8);
  const allowed = ENTITY_OPERATIONS[c.entityType];
  if (!allowed) throw validation(`Unknown entityType ${c.entityType}.`, 'entityType');
  if (!allowed.includes(c.operation)) throw validation(`${c.operation} is not valid for ${c.entityType}.`, 'operation');
  return { clientChangeId, entityType: c.entityType, operation: c.operation,
    entityId: c.entityId ?? null, payload: c.payload && typeof c.payload === 'object' ? c.payload : {} };
}

export function sync(db, userId, body, requestId) {
  const installation = requiredText(body.deviceInstallationId, 'deviceInstallationId', 100, 8);
  if (!['android', 'web'].includes(body.platform)) throw validation('platform must be android or web.', 'platform');
  const appVersion = requiredText(body.appVersion, 'appVersion', 40);
  if (!Number.isInteger(body.lastSyncToken) || body.lastSyncToken < 0) throw validation('lastSyncToken must be a non-negative integer.', 'lastSyncToken');
  const changes = Array.isArray(body.changes) ? body.changes : [];
  if (changes.length > MAX_CHANGES) throw validation(`At most ${MAX_CHANGES} changes per sync.`, 'changes');

  const ts = nowIso();
  let device = db.prepare('SELECT * FROM offline_sync_devices WHERE user_id = ? AND device_installation_id = ?').get(userId, installation);
  if (device && device.revoked_at) throw new AppError(403, 'DEVICE_REVOKED', 'This device has been revoked.');
  if (!device) {
    device = { sync_device_id: randomUUID() };
    db.prepare(`INSERT INTO offline_sync_devices
      (sync_device_id, user_id, device_installation_id, platform, app_version, last_sync_token, last_seen_at, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?, ?)`).run(device.sync_device_id, userId, installation, body.platform, appVersion, ts, ts);
  } else {
    db.prepare('UPDATE offline_sync_devices SET platform = ?, app_version = ?, last_seen_at = ? WHERE sync_device_id = ?')
      .run(body.platform, appVersion, ts, device.sync_device_id);
  }

  const results = [];
  for (const raw of changes) {
    const c = validateChange(raw);
    const seen = db.prepare('SELECT 1 FROM offline_sync_changes WHERE sync_device_id = ? AND client_change_id = ?')
      .get(device.sync_device_id, c.clientChangeId);
    if (seen) {
      results.push({ clientChangeId: c.clientChangeId, result: 'duplicate' });
      continue;
    }
    let outcome;
    try {
      outcome = applyChange(db, userId, c, requestId);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      outcome = { result: 'rejected', code: err.code };
    }
    db.prepare(`INSERT INTO offline_sync_changes
      (sync_change_id, sync_device_id, client_change_id, entity_type, entity_id, operation, payload, result_status, result_code, received_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), device.sync_device_id, c.clientChangeId, c.entityType,
      c.entityId, c.operation, JSON.stringify(c.payload), outcome.result, outcome.code ?? null, ts);
    results.push({ clientChangeId: c.clientChangeId, result: outcome.result, code: outcome.code ?? null,
      serverState: outcome.serverState ?? null });
  }

  // Server changes since the client's token. Latest change per record wins; removed or
  // no-longer-public records are reported as removals.
  const nextToken = db.prepare('SELECT COALESCE(MAX(seq), 0) AS t FROM platform_change_log').get().t;
  const changed = db.prepare(`SELECT entity_id, MAX(seq) AS seq FROM platform_change_log
    WHERE seq > ? AND entity_type = 'directory_record' GROUP BY entity_id ORDER BY seq`).all(body.lastSyncToken);
  const serverChanges = changed.map((row) => {
    const detail = readDetail(db, row.entity_id);
    if (detail && PUBLIC_STATUSES.includes(detail.status)) {
      return { entityType: 'directory_record', entityId: row.entity_id, action: 'upsert', record: detail };
    }
    return { entityType: 'directory_record', entityId: row.entity_id, action: 'remove' };
  });

  db.prepare('UPDATE offline_sync_devices SET last_sync_token = ?, last_seen_at = ? WHERE sync_device_id = ?')
    .run(nextToken, ts, device.sync_device_id);

  const favorites = db.prepare('SELECT record_id FROM offline_favorites WHERE user_id = ? AND deleted_at IS NULL')
    .all(userId).map((f) => f.record_id);

  return { status: 200, body: {
    results,
    serverChanges,
    favorites,
    defaultCity: serverDefaultCity(db, userId),
    nextSyncToken: nextToken,
  } };
}
