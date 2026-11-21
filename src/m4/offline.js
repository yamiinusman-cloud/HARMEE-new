import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError, conflict, validation } from '../kernel/errors.js';
import { recordAudit } from '../kernel/audit.js';
import { nowIso } from '../kernel/time.js';
import { withTransaction } from '../db/connection.js';
import { requiredText } from '../m2/policy.js';
import { PUBLIC_STATUSES, readDetail, readRecordCore } from '../m2/read.js';
import { DEFAULT_OFFLINE_CAP_BYTES } from '../m1/identity.js';

// Size model. These constants are PROVISIONAL placeholders until measured on real
// content. Estimates are shown to the user before download (FR-M4-004).
export const SIZE_MODEL = {
  perDirectoryRecordBytes: 4096,
  perFavoriteBytes: 1024,
  mapBytesPerKm2: 2000000,
};
const MAX_RECORDS_PER_PACKAGE = 500;
const PACKAGE_TYPES = ['map_region', 'directory_subset', 'favorites', 'emergency'];

const emergencyPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'ref', 'emergency.json');
const emergencyContent = JSON.parse(readFileSync(emergencyPath, 'utf8'));

// BR-018: offline map content only when provider licensing permits. Off by default.
export const mapOfflineLicensed = () => process.env.MAP_OFFLINE_LICENSED === 'true';

function storageUsed(db, userId) {
  return db.prepare(`SELECT COALESCE(SUM(actual_size_bytes), 0) AS n FROM offline_packages
    WHERE user_id = ? AND status = 'ready'`).get(userId).n;
}

function userCap(db, userId) {
  const row = db.prepare('SELECT offline_storage_cap_bytes FROM personal_user_preferences WHERE user_id = ?').get(userId);
  return row ? row.offline_storage_cap_bytes : DEFAULT_OFFLINE_CAP_BYTES;
}

function parseBbox(raw) {
  const parts = String(raw).split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n)) || parts[0] >= parts[2] || parts[1] >= parts[3]) {
    throw validation('bbox must be minLng,minLat,maxLng,maxLat.', 'bbox');
  }
  return { minLng: parts[0], minLat: parts[1], maxLng: parts[2], maxLat: parts[3] };
}

// Resolves a selection to concrete items and an estimated size. Nothing is written.
function resolve(db, userId, packageType, selection) {
  const sel = selection && typeof selection === 'object' ? selection : {};
  if (packageType === 'map_region') {
    if (!mapOfflineLicensed()) {
      throw new AppError(403, 'OFFLINE_NOT_LICENSED', 'Offline map packages are not available until provider licensing is confirmed.');
    }
    const b = parseBbox(sel.bbox);
    const midLat = (b.minLat + b.maxLat) / 2;
    const km2 = (b.maxLat - b.minLat) * 111 * (b.maxLng - b.minLng) * 111 * Math.cos((midLat * Math.PI) / 180);
    const size = Math.round(km2 * SIZE_MODEL.mapBytesPerKm2);
    return { selection: { bbox: sel.bbox }, items: [], size, caveats: ['Map tiles depend on provider licensing.'], features: ['map_view'] };
  }

  if (packageType === 'directory_subset') {
    const city = db.prepare('SELECT city_id, code FROM ref_cities WHERE code = ? AND is_active = 1').get(sel.city);
    if (!city) throw validation('selection.city must be a known city code.', 'city');
    const rows = db.prepare(`SELECT r.record_id, r.version_number FROM directory_records r
      JOIN ref_categories c ON c.category_id = r.category_id
      WHERE r.city_id = ? AND r.status IN ('published','stale') AND (? IS NULL OR c.code = ?)
      ORDER BY r.record_name LIMIT ?`).all(city.city_id, sel.category ?? null, sel.category ?? null, MAX_RECORDS_PER_PACKAGE + 1);
    if (rows.length > MAX_RECORDS_PER_PACKAGE) {
      throw validation(`This selection has more than ${MAX_RECORDS_PER_PACKAGE} records. Narrow it by category.`, 'selection');
    }
    const items = rows.map((r) => ({ type: 'directory_record', ref: r.record_id,
      version: String(r.version_number), size: SIZE_MODEL.perDirectoryRecordBytes }));
    return { selection: { city: city.code, category: sel.category ?? null }, items,
      size: items.reduce((n, i) => n + i.size, 0),
      caveats: ['Availability, live routing and payments need a connection.'],
      features: ['directory_search', 'directory_detail'] };
  }

  if (packageType === 'favorites') {
    const rows = db.prepare(`SELECT record_id FROM offline_favorites WHERE user_id = ? AND deleted_at IS NULL`).all(userId);
    const items = rows.map((r) => ({ type: 'favorite', ref: r.record_id, version: null, size: SIZE_MODEL.perFavoriteBytes }));
    return { selection: {}, items, size: items.reduce((n, i) => n + i.size, 0), caveats: [], features: ['favorites_list'] };
  }

  // emergency
  const verified = emergencyContent.contacts.filter((c) => c.verified === true && c.number);
  const caveats = verified.length === 0 ? ['No verified emergency contacts are configured yet.'] : [];
  const items = verified.map((c) => ({ type: 'emergency_item', ref: c.code, version: '1', size: 256 }));
  return { selection: {}, items, size: items.reduce((n, i) => n + i.size, 0), caveats, features: ['emergency_contacts'] };
}

function estimateBody(db, userId, body) {
  const packageType = body.packageType;
  if (!PACKAGE_TYPES.includes(packageType)) throw validation('packageType is not recognized.', 'packageType');
  const r = resolve(db, userId, packageType, body.selection);
  const used = storageUsed(db, userId);
  const cap = userCap(db, userId);
  return {
    packageType,
    estimatedSizeBytes: r.size,
    itemCount: r.items.length,
    storageUsedBytes: used,
    storageCapBytes: cap,
    wouldExceedCap: used + r.size > cap,
    caveats: r.caveats,
  };
}

export function estimate(db, userId, body) {
  return { status: 200, body: estimateBody(db, userId, body) };
}

export function createPackage(db, userId, body, requestId) {
  const packageType = body.packageType;
  if (!PACKAGE_TYPES.includes(packageType)) throw validation('packageType is not recognized.', 'packageType');
  const name = requiredText(body.packageName, 'packageName', 200);
  const r = resolve(db, userId, packageType, body.selection);
  const cap = userCap(db, userId);
  if (storageUsed(db, userId) + r.size > cap) {
    throw conflict('STORAGE_CAP_EXCEEDED', 'This package would exceed your offline storage cap. Remove a package or raise the cap.');
  }

  const id = randomUUID();
  const ts = nowIso();
  const manifest = {
    schema: 'offline-package/1',
    packageType,
    selection: r.selection,
    generatedAt: ts,
    offlineFeatures: r.features,
    caveats: r.caveats,
    itemCount: r.items.length,
  };
  const manifestJson = JSON.stringify(manifest);
  const checksum = createHash('sha256').update(manifestJson).digest('hex');

  withTransaction(db, () => {
    db.prepare(`INSERT INTO offline_packages
      (package_id, user_id, package_type, package_name, selection, status, estimated_size_bytes, actual_size_bytes,
       package_version, checksum_sha256, manifest, requested_at, ready_at)
      VALUES (?, ?, ?, ?, ?, 'ready', ?, ?, 1, ?, ?, ?, ?)`)
      .run(id, userId, packageType, name, JSON.stringify(r.selection), r.size, r.size, checksum, manifestJson, ts, ts);
    for (const item of r.items) {
      db.prepare(`INSERT INTO offline_package_items (package_item_id, package_id, item_type, item_reference, content_version, size_bytes)
        VALUES (?, ?, ?, ?, ?, ?)`).run(randomUUID(), id, item.type === 'directory_record' ? 'directory_record'
        : item.type === 'favorite' ? 'favorite' : item.type === 'emergency_item' ? 'emergency_item' : 'map_tile_set',
        item.ref, item.version, item.size);
    }
    recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId, action: 'offline.package_created',
      entity: id, detail: { packageType, sizeBytes: r.size, itemCount: r.items.length }, requestId });
  });

  return { status: 201, body: { packageId: id, status: 'ready', actualSizeBytes: r.size, checksumSha256: checksum } };
}

export function listPackages(db, userId) {
  const rows = db.prepare(`SELECT package_id, package_name, package_type, status, actual_size_bytes, package_version,
      checksum_sha256, ready_at FROM offline_packages WHERE user_id = ? AND status != 'deleted' ORDER BY requested_at`).all(userId);
  return { status: 200, body: {
    storageUsedBytes: storageUsed(db, userId),
    storageCapBytes: userCap(db, userId),
    packages: rows.map((p) => ({ packageId: p.package_id, name: p.package_name, type: p.package_type, status: p.status,
      sizeBytes: p.actual_size_bytes, version: p.package_version, checksumSha256: p.checksum_sha256, readyAt: p.ready_at })),
  } };
}

// Returns the manifest so the client can verify its checksum before activating it (FR-M4-011).
export function getPackage(db, userId, packageId) {
  const p = db.prepare(`SELECT * FROM offline_packages WHERE package_id = ? AND user_id = ? AND status != 'deleted'`).get(packageId, userId);
  if (!p) throw new AppError(404, 'NOT_FOUND', 'Package not found.');
  const itemCount = db.prepare('SELECT COUNT(*) AS n FROM offline_package_items WHERE package_id = ?').get(packageId).n;
  return { status: 200, body: {
    packageId: p.package_id, name: p.package_name, type: p.package_type, status: p.status,
    sizeBytes: p.actual_size_bytes, version: p.package_version, checksumSha256: p.checksum_sha256,
    readyAt: p.ready_at, itemCount, manifest: JSON.parse(p.manifest),
  } };
}

export function deletePackage(db, userId, packageId, requestId) {
  const p = db.prepare(`SELECT package_id FROM offline_packages WHERE package_id = ? AND user_id = ? AND status != 'deleted'`).get(packageId, userId);
  if (!p) throw new AppError(404, 'NOT_FOUND', 'Package not found.');
  const ts = nowIso();
  withTransaction(db, () => {
    db.prepare(`UPDATE offline_packages SET status = 'deleted', deleted_at = ? WHERE package_id = ?`).run(ts, packageId);
    db.prepare('DELETE FROM offline_package_items WHERE package_id = ?').run(packageId);
    recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId, action: 'offline.package_deleted',
      entity: packageId, requestId });
  });
  return { status: 200, body: { packageId, status: 'deleted' } };
}

// ---- favorites (union merge semantics, FR-M4-019) ----

export function addFavorite(db, userId, recordId) {
  const core = readRecordCore(db, recordId);
  if (!core || !PUBLIC_STATUSES.includes(core.status)) throw new AppError(404, 'NOT_FOUND', 'Record not found.');
  const exists = db.prepare(`SELECT 1 FROM offline_favorites WHERE user_id = ? AND record_id = ? AND deleted_at IS NULL`).get(userId, recordId);
  if (!exists) {
    db.prepare('INSERT INTO offline_favorites (favorite_id, user_id, record_id, created_at) VALUES (?, ?, ?, ?)')
      .run(randomUUID(), userId, recordId, nowIso());
  }
  return { status: exists ? 200 : 201, body: { recordId, favorite: true } };
}

export function removeFavorite(db, userId, recordId) {
  const r = db.prepare(`UPDATE offline_favorites SET deleted_at = ? WHERE user_id = ? AND record_id = ? AND deleted_at IS NULL`)
    .run(nowIso(), userId, recordId);
  return { status: 200, body: { recordId, favorite: false, changed: r.changes > 0 } };
}

export function listFavorites(db, userId) {
  const rows = db.prepare(`SELECT f.record_id, r.record_name, r.status FROM offline_favorites f
    JOIN directory_records r ON r.record_id = f.record_id
    WHERE f.user_id = ? AND f.deleted_at IS NULL ORDER BY r.record_name`).all(userId);
  return { status: 200, body: { favorites: rows.map((r) => ({ recordId: r.record_id, name: r.record_name, status: r.status })) } };
}

// ---- private notes (never merged into published records, FR-M4-020) ----

export function createNote(db, userId, body) {
  const recordId = requiredText(body.recordId, 'recordId', 64);
  const core = readRecordCore(db, recordId);
  if (!core) throw new AppError(404, 'NOT_FOUND', 'Record not found.');
  const text = requiredText(body.noteText, 'noteText', 2000);
  const id = randomUUID();
  const ts = nowIso();
  db.prepare(`INSERT INTO offline_user_notes (note_id, user_id, record_id, note_text, base_record_version, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, userId, recordId, text, core.version_number, ts, ts);
  return { status: 201, body: { noteId: id, recordId, baseRecordVersion: core.version_number } };
}

export function updateNote(db, userId, noteId, body) {
  const text = requiredText(body.noteText, 'noteText', 2000);
  const r = db.prepare(`UPDATE offline_user_notes SET note_text = ?, updated_at = ? WHERE note_id = ? AND user_id = ? AND deleted_at IS NULL`)
    .run(text, nowIso(), noteId, userId);
  if (r.changes === 0) throw new AppError(404, 'NOT_FOUND', 'Note not found.');
  return { status: 200, body: { noteId, updated: true } };
}

export function listNotes(db, userId, query) {
  const recordId = query.get('recordId');
  const rows = db.prepare(`SELECT note_id, record_id, note_text, base_record_version, updated_at FROM offline_user_notes
    WHERE user_id = ? AND deleted_at IS NULL AND (? IS NULL OR record_id = ?) ORDER BY updated_at DESC`)
    .all(userId, recordId, recordId);
  return { status: 200, body: { notes: rows.map((n) => ({ noteId: n.note_id, recordId: n.record_id, text: n.note_text,
    baseRecordVersion: n.base_record_version, updatedAt: n.updated_at })) } };
}


