import { randomBytes, randomUUID } from 'node:crypto';
import { AppError, conflict, notAllowed, validation } from '../kernel/errors.js';
import { recordAudit } from '../kernel/audit.js';
import { addDaysIso, nowIso } from '../kernel/time.js';
import { withTransaction } from '../db/connection.js';
import { requireRole, requireActiveEditor } from '../kernel/rbac.js';
import { getDefaultCityId, hasConsent, readProfile } from '../m1/identity.js';
import { readDetail, readRecordCore, PUBLIC_STATUSES } from '../m2/read.js';
import { requiredText } from '../m2/policy.js';

// Retention after removal (A14: 30 days proposed, subject to legal review).
const REMOVAL_RETENTION_DAYS = 30;
const NOTIFICATION_LIMIT_PER_HOUR = 5;

const isActiveApp = (app) => app && app.status === 'approved' && app.current_version_id;

function slugFor(name) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'app';
  return `${base}-${randomBytes(3).toString('hex')}`;
}

// Automated checks before review (FR-M5-003): structure, permissions, service area, contact.
function validateManifest(db, raw, retentionRaw) {
  if (!raw || typeof raw !== 'object') throw validation('manifest is required.', 'manifest');
  const areas = Array.isArray(raw.serviceAreas) ? raw.serviceAreas : [];
  if (areas.length === 0 || areas.length > 20) throw validation('manifest.serviceAreas needs 1 to 20 entries.', 'serviceAreas');
  const resolvedAreas = areas.map((a) => {
    const city = db.prepare('SELECT city_id, code FROM ref_cities WHERE code = ? AND is_active = 1').get(a?.cityCode);
    if (!city) throw validation(`Unknown service-area city ${a?.cityCode}.`, 'serviceAreas');
    let subcityId = null;
    if (a.subcityCode) {
      const sub = db.prepare('SELECT subcity_id FROM ref_subcities WHERE code = ? AND city_id = ? AND is_active = 1')
        .get(a.subcityCode, city.city_id);
      if (!sub) throw validation('Service-area subcity does not belong to its city.', 'serviceAreas');
      subcityId = sub.subcity_id;
    }
    return { cityId: city.city_id, subcityId, cityCode: city.code, subcityCode: a.subcityCode ?? null };
  });

  const perms = Array.isArray(raw.permissions) ? raw.permissions : [];
  if (perms.length > 5) throw validation('At most 5 permissions can be requested.', 'permissions');
  const seen = new Set();
  const resolvedPerms = perms.map((p) => {
    const code = p?.code;
    if (seen.has(code)) throw validation(`Permission ${code} is listed twice.`, 'permissions');
    seen.add(code);
    const cat = db.prepare('SELECT permission_code FROM miniapp_permission_catalog WHERE permission_code = ? AND is_active = 1').get(code);
    if (!cat) throw validation(`Permission ${code} is not in the Phase 1 catalog.`, 'permissions');
    return { code, purpose: requiredText(p.purpose, 'permissions.purpose', 300, 10) };
  });

  return {
    serviceAreas: resolvedAreas,
    permissions: resolvedPerms,
    retention: requiredText(retentionRaw, 'dataRetentionStatement', 1000, 20),
    manifest: { serviceAreas: resolvedAreas.map(({ cityCode, subcityCode }) => ({ cityCode, subcityCode })),
      permissions: resolvedPerms },
  };
}

function insertVersion(db, appId, checked, userId) {
  const { n } = db.prepare('SELECT COALESCE(MAX(version_number), 0) + 1 AS n FROM miniapp_versions WHERE mini_app_id = ?').get(appId);
  const versionId = randomUUID();
  const ts = nowIso();
  db.prepare(`INSERT INTO miniapp_versions
    (mini_app_version_id, mini_app_id, version_number, manifest, data_retention_statement, status, submitted_by_user_id, submitted_at)
    VALUES (?, ?, ?, ?, ?, 'submitted', ?, ?)`).run(versionId, appId, n, JSON.stringify(checked.manifest), checked.retention, userId, ts);
  for (const p of checked.permissions) {
    db.prepare(`INSERT INTO miniapp_version_permissions (mini_app_version_id, permission_code, requested_purpose, approved)
      VALUES (?, ?, ?, 0)`).run(versionId, p.code, p.purpose);
  }
  return { versionId, versionNumber: n };
}

export function submitMiniApp(db, userId, body, requestId) {
  const displayName = requiredText(body.displayName, 'displayName', 200);
  const contact = requiredText(body.operatorContact, 'operatorContact', 240, 5);
  const support = requiredText(body.supportRoute, 'supportRoute', 500, 5);
  const short = body.shortDescription ? requiredText(body.shortDescription, 'shortDescription', 500) : null;
  const record = readRecordCore(db, body.linkedRecordId);
  if (!record) throw new AppError(404, 'NOT_FOUND', 'Linked record not found.');
  requireActiveEditor(db, userId, record.org_id);
  if (!record.is_verified) throw conflict('RECORD_NOT_VERIFIED', 'A mini-app must link to a verified directory record (BR-008).');
  const checked = validateManifest(db, body.manifest, body.dataRetentionStatement);

  const appId = randomUUID();
  const ts = nowIso();
  let version;
  withTransaction(db, () => {
    db.prepare(`INSERT INTO miniapp_mini_apps
      (mini_app_id, organization_id, linked_record_id, display_name, short_description, operator_contact, support_route,
       status, submitted_by_user_id, created_at, updated_at, slug)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?, ?, ?)`)
      .run(appId, record.org_id, record.record_id, displayName, short, contact, support, userId, ts, ts, slugFor(displayName));
    version = insertVersion(db, appId, checked, userId);
    recordAudit(db, { actorId: userId, actorType: 'operator', action: 'miniapp.submitted', entity: appId, requestId });
  });
  return { status: 201, body: { miniAppId: appId, versionId: version.versionId, versionNumber: version.versionNumber, status: 'submitted' } };
}

function assertOperatorOfApp(db, userId, app) {
  const row = db.prepare(`SELECT 1 FROM miniapp_mini_apps a
    JOIN directory_organization_editors e ON e.organization_id = a.organization_id
    WHERE a.mini_app_id = ? AND e.user_id = ? AND e.status = 'active'`).get(app.mini_app_id, userId);
  if (!row) throw notAllowed('NOT_ORGANIZATION_EDITOR', 'You are not an editor for this mini-app\'s organization.');
}

export function addVersion(db, userId, appId, body, requestId) {
  const app = db.prepare('SELECT * FROM miniapp_mini_apps WHERE mini_app_id = ?').get(appId);
  if (!app || app.status === 'removed') throw new AppError(404, 'NOT_FOUND', 'Mini-app not found.');
  assertOperatorOfApp(db, userId, app);
  const pending = db.prepare(`SELECT 1 FROM miniapp_versions WHERE mini_app_id = ? AND status = 'submitted'`).get(appId);
  if (pending) throw conflict('PENDING_REVIEW', 'A version is already awaiting review.');
  const checked = validateManifest(db, body.manifest, body.dataRetentionStatement);
  let version;
  withTransaction(db, () => {
    version = insertVersion(db, appId, checked, userId);
    // An approved app keeps serving its current version until the new one is approved.
    if (!app.current_version_id) {
      db.prepare(`UPDATE miniapp_mini_apps SET status = 'submitted', updated_at = ? WHERE mini_app_id = ?`).run(nowIso(), appId);
    }
    recordAudit(db, { actorId: userId, actorType: 'operator', action: 'miniapp.version_submitted', entity: appId, requestId });
  });
  return { status: 201, body: { versionId: version.versionId, versionNumber: version.versionNumber, status: 'submitted' } };
}

export function getOperatorView(db, userId, appId) {
  const app = db.prepare('SELECT * FROM miniapp_mini_apps WHERE mini_app_id = ?').get(appId);
  if (!app) throw new AppError(404, 'NOT_FOUND', 'Mini-app not found.');
  assertOperatorOfApp(db, userId, app);
  const versions = db.prepare(`SELECT mini_app_version_id, version_number, status, submitted_at, approved_at
    FROM miniapp_versions WHERE mini_app_id = ? ORDER BY version_number`).all(appId);
  const reviews = db.prepare(`SELECT decision, review_notes, created_at FROM miniapp_reviews
    WHERE mini_app_id = ? ORDER BY created_at DESC LIMIT 20`).all(appId);
  return { status: 200, body: {
    miniAppId: app.mini_app_id, displayName: app.display_name, status: app.status,
    suspendedReason: app.suspended_reason,
    versions: versions.map((v) => ({ versionId: v.mini_app_version_id, number: v.version_number, status: v.status,
      submittedAt: v.submitted_at, approvedAt: v.approved_at })),
    reviews: reviews.map((r) => ({ decision: r.decision, notes: r.review_notes, at: r.created_at })),
  } };
}

export function reviewQueue(db, reviewerId) {
  requireRole(db, reviewerId, 'reviewer');
  const rows = db.prepare(`SELECT v.mini_app_version_id, v.mini_app_id, v.version_number, v.submitted_at, a.display_name
    FROM miniapp_versions v JOIN miniapp_mini_apps a ON a.mini_app_id = v.mini_app_id
    WHERE v.status = 'submitted' ORDER BY v.submitted_at LIMIT 100`).all();
  const live = db.prepare(`SELECT mini_app_id, display_name, status FROM miniapp_mini_apps
    WHERE status IN ('approved','suspended') ORDER BY display_name`).all();
  return { status: 200, body: {
    versions: rows.map((r) => ({ versionId: r.mini_app_version_id, miniAppId: r.mini_app_id,
      name: r.display_name, number: r.version_number, submittedAt: r.submitted_at })),
    liveApps: live.map((a) => ({ miniAppId: a.mini_app_id, name: a.display_name, status: a.status })),
  } };
}

// Full detail of a submitted version for review (manifest and requested permissions with purposes).
export function reviewVersion(db, reviewerId, appId, versionId) {
  requireRole(db, reviewerId, 'reviewer');
  const v = db.prepare(`SELECT v.*, a.display_name, a.operator_contact, a.support_route, a.short_description,
      r.record_name AS linked_record_name
    FROM miniapp_versions v JOIN miniapp_mini_apps a ON a.mini_app_id = v.mini_app_id
    JOIN directory_records r ON r.record_id = a.linked_record_id
    WHERE v.mini_app_version_id = ? AND v.mini_app_id = ?`).get(versionId, appId);
  if (!v) throw new AppError(404, 'NOT_FOUND', 'Version not found.');
  const perms = db.prepare(`SELECT permission_code, requested_purpose FROM miniapp_version_permissions
    WHERE mini_app_version_id = ? ORDER BY permission_code`).all(versionId);
  return { status: 200, body: {
    miniAppId: appId, versionId, versionNumber: v.version_number, status: v.status, name: v.display_name,
    shortDescription: v.short_description, operatorContact: v.operator_contact, supportRoute: v.support_route,
    linkedRecordName: v.linked_record_name, dataRetentionStatement: v.data_retention_statement,
    serviceAreas: JSON.parse(v.manifest).serviceAreas,
    permissions: perms.map((p) => ({ code: p.permission_code, purpose: p.requested_purpose })),
  } };
}

// Mini-apps the user submitted or edits through an organization.
export function myMiniApps(db, userId) {
  const rows = db.prepare(`SELECT DISTINCT a.mini_app_id, a.display_name, a.status, a.suspended_reason, a.current_version_id
    FROM miniapp_mini_apps a
    LEFT JOIN directory_organization_editors e ON e.organization_id = a.organization_id AND e.user_id = ? AND e.status = 'active'
    WHERE a.submitted_by_user_id = ? OR e.user_id IS NOT NULL
    ORDER BY a.display_name`).all(userId, userId);
  return { status: 200, body: { miniApps: rows.map((a) => ({ miniAppId: a.mini_app_id, name: a.display_name,
    status: a.status, suspendedReason: a.suspended_reason, live: !!a.current_version_id && a.status === 'approved' })) } };
}

// Reviewer decision on a submitted version (FR-M5-008, FR-M5-009).
export function decideVersion(db, reviewerId, appId, versionId, body, requestId) {
  requireRole(db, reviewerId, 'reviewer');
  const v = db.prepare('SELECT * FROM miniapp_versions WHERE mini_app_version_id = ? AND mini_app_id = ?').get(versionId, appId);
  if (!v) throw new AppError(404, 'NOT_FOUND', 'Version not found.');
  if (v.status !== 'submitted') throw conflict('INVALID_STATE', 'This version is not awaiting review.');
  if (v.submitted_by_user_id === reviewerId) throw notAllowed('SELF_REVIEW_NOT_ALLOWED', 'You cannot review your own submission.');
  if (!['approve', 'reject', 'changes_requested'].includes(body.decision)) throw validation('decision must be approve, reject, or changes_requested.', 'decision');
  const note = body.decision === 'approve' ? (body.reviewNote ? requiredText(body.reviewNote, 'reviewNote', 1000, 5) : null)
    : requiredText(body.reviewNote, 'reviewNote', 1000, 5);
  const ts = nowIso();
  const app = db.prepare('SELECT * FROM miniapp_mini_apps WHERE mini_app_id = ?').get(appId);

  if (body.decision !== 'approve') {
    withTransaction(db, () => {
      db.prepare(`UPDATE miniapp_versions SET status = 'rejected' WHERE mini_app_version_id = ?`).run(versionId);
      if (!app.current_version_id) {
        db.prepare(`UPDATE miniapp_mini_apps SET status = 'rejected', updated_at = ? WHERE mini_app_id = ?`).run(ts, appId);
      }
      const stored = body.decision === 'reject' ? 'rejected' : 'changes_requested';
      db.prepare(`INSERT INTO miniapp_reviews (review_id, mini_app_id, mini_app_version_id, reviewer_user_id, decision, review_notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), appId, versionId, reviewerId, stored, note, ts);
      recordAudit(db, { actorId: reviewerId, actorType: 'admin', action: 'miniapp.version_rejected', entity: appId, requestId });
    });
    return { status: 200, body: { status: 'rejected', decision: body.decision === 'reject' ? 'rejected' : 'changes_requested' } };
  }

  const perms = db.prepare('SELECT permission_code FROM miniapp_version_permissions WHERE mini_app_version_id = ?').all(versionId)
    .map((p) => p.permission_code);
  const approvedPerms = Array.isArray(body.approvedPermissions) ? body.approvedPermissions : perms;
  if (approvedPerms.some((p) => !perms.includes(p))) throw validation('approvedPermissions must be a subset of the requested permissions.', 'approvedPermissions');
  const areas = JSON.parse(v.manifest).serviceAreas;

  withTransaction(db, () => {
    for (const p of perms) {
      db.prepare(`UPDATE miniapp_version_permissions SET approved = ? WHERE mini_app_version_id = ? AND permission_code = ?`)
        .run(approvedPerms.includes(p) ? 1 : 0, versionId, p);
    }
    if (app.current_version_id) {
      db.prepare(`UPDATE miniapp_versions SET status = 'retired' WHERE mini_app_version_id = ?`).run(app.current_version_id);
    }
    db.prepare(`UPDATE miniapp_versions SET status = 'approved', approved_at = ? WHERE mini_app_version_id = ?`).run(ts, versionId);
    db.prepare('DELETE FROM miniapp_service_areas WHERE mini_app_id = ?').run(appId);
    for (const a of areas) {
      const city = db.prepare('SELECT city_id FROM ref_cities WHERE code = ?').get(a.cityCode);
      const sub = a.subcityCode ? db.prepare('SELECT subcity_id FROM ref_subcities WHERE code = ? AND city_id = ?').get(a.subcityCode, city.city_id) : null;
      db.prepare(`INSERT INTO miniapp_service_areas (service_area_id, mini_app_id, city_id, subcity_id, approved_by_user_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`).run(randomUUID(), appId, city.city_id, sub ? sub.subcity_id : null, reviewerId, ts);
    }
    db.prepare(`UPDATE miniapp_mini_apps SET status = 'approved', current_version_id = ?, updated_at = ? WHERE mini_app_id = ?`)
      .run(versionId, ts, appId);
    db.prepare(`INSERT INTO miniapp_reviews (review_id, mini_app_id, mini_app_version_id, reviewer_user_id, decision, review_notes, created_at)
      VALUES (?, ?, ?, ?, 'approved', ?, ?)`).run(randomUUID(), appId, versionId, reviewerId, note, ts);
    recordAudit(db, { actorId: reviewerId, actorType: 'admin', action: 'miniapp.version_approved', entity: appId,
      detail: { approvedPermissions: approvedPerms }, requestId });
  });
  return { status: 200, body: { status: 'approved', approvedPermissions: approvedPerms } };
}

// Suspension disables bridge access at once (FR-M5-010, FR-M5-011, BR-012).
export function suspend(db, reviewerId, appId, body, requestId) {
  requireRole(db, reviewerId, 'reviewer');
  const app = db.prepare('SELECT * FROM miniapp_mini_apps WHERE mini_app_id = ?').get(appId);
  if (!app) throw new AppError(404, 'NOT_FOUND', 'Mini-app not found.');
  if (app.status !== 'approved') throw conflict('INVALID_STATE', 'Only approved mini-apps can be suspended.');
  const reason = requiredText(body.reason, 'reason', 1000, 5);
  const ts = nowIso();
  withTransaction(db, () => {
    db.prepare(`UPDATE miniapp_mini_apps SET status = 'suspended', suspended_reason = ?, updated_at = ? WHERE mini_app_id = ?`)
      .run(reason, ts, appId);
    db.prepare(`INSERT INTO miniapp_reviews (review_id, mini_app_id, mini_app_version_id, reviewer_user_id, decision, review_notes, created_at)
      VALUES (?, ?, ?, ?, 'suspended', ?, ?)`).run(randomUUID(), appId, app.current_version_id, reviewerId, reason, ts);
    recordAudit(db, { actorId: reviewerId, actorType: 'admin', action: 'miniapp.suspended', entity: appId, requestId });
  });
  return { status: 200, body: { status: 'suspended' } };
}

// Removal revokes all grants and schedules deletion of mini-app-held data (FR-M5-012).
export function remove(db, reviewerId, appId, body, requestId) {
  requireRole(db, reviewerId, 'reviewer');
  const app = db.prepare('SELECT * FROM miniapp_mini_apps WHERE mini_app_id = ?').get(appId);
  if (!app || app.status === 'removed') throw new AppError(404, 'NOT_FOUND', 'Mini-app not found.');
  const reason = requiredText(body.reason, 'reason', 1000, 5);
  const ts = nowIso();
  withTransaction(db, () => {
    db.prepare(`UPDATE miniapp_mini_apps SET status = 'removed', suspended_reason = ?, deletion_due_at = ?, updated_at = ?
      WHERE mini_app_id = ?`).run(reason, addDaysIso(REMOVAL_RETENTION_DAYS), ts, appId);
    db.prepare(`UPDATE miniapp_user_permission_grants SET revoked_at = ? WHERE mini_app_id = ? AND revoked_at IS NULL`).run(ts, appId);
    db.prepare(`INSERT INTO miniapp_reviews (review_id, mini_app_id, mini_app_version_id, reviewer_user_id, decision, review_notes, created_at)
      VALUES (?, ?, ?, ?, 'removed', ?, ?)`).run(randomUUID(), appId, app.current_version_id, reviewerId, reason, ts);
    recordAudit(db, { actorId: reviewerId, actorType: 'admin', action: 'miniapp.removed', entity: appId, requestId });
  });
  return { status: 200, body: { status: 'removed', deletionDueAt: addDaysIso(REMOVAL_RETENTION_DAYS) } };
}

// Catalog: approved, non-suspended apps whose approved service area includes the city (FR-M5-004, FR-M5-006).
export function catalog(db, userId, q) {
  let city = null;
  const code = q.get('city');
  if (code) city = db.prepare('SELECT city_id, code FROM ref_cities WHERE code = ? AND is_active = 1').get(code);
  else if (userId) {
    const id = getDefaultCityId(db, userId);
    if (id) city = db.prepare('SELECT city_id, code FROM ref_cities WHERE city_id = ?').get(id);
  }
  if (!city) throw new AppError(400, 'CITY_REQUIRED', 'Provide a city.', { field: 'city' });

  const rows = db.prepare(`SELECT DISTINCT a.mini_app_id, a.display_name, a.short_description, a.operator_contact,
      a.support_route, a.current_version_id, a.linked_record_id
    FROM miniapp_mini_apps a JOIN miniapp_service_areas s ON s.mini_app_id = a.mini_app_id
    WHERE s.city_id = ? AND a.status = 'approved' AND a.current_version_id IS NOT NULL
    ORDER BY a.display_name`).all(city.city_id);

  const items = rows.flatMap((a) => {
    const linked = readDetail(db, a.linked_record_id);
    if (!linked || !PUBLIC_STATUSES.includes(linked.status)) return [];
    const perms = db.prepare('SELECT permission_code FROM miniapp_version_permissions WHERE mini_app_version_id = ? AND approved = 1')
      .all(a.current_version_id).map((p) => p.permission_code);
    return [{ miniAppId: a.mini_app_id, displayName: a.display_name, shortDescription: a.short_description,
      operatorContact: a.operator_contact, supportRoute: a.support_route,
      linkedRecord: { id: linked.recordId, name: linked.name, verifiedAt: linked.provenance.lastVerifiedAt },
      permissions: perms }];
  });
  return { status: 200, body: { filteredCity: { code: city.code }, items } };
}

function activeGrant(db, userId, appId, perm) {
  return db.prepare(`SELECT grant_id FROM miniapp_user_permission_grants
    WHERE user_id = ? AND mini_app_id = ? AND permission_code = ? AND revoked_at IS NULL`).get(userId, appId, perm);
}

function approvedPermission(db, versionId, perm) {
  return db.prepare(`SELECT approved, requested_purpose FROM miniapp_version_permissions
    WHERE mini_app_version_id = ? AND permission_code = ?`).get(versionId, perm);
}

export function setGrant(db, userId, appId, body, requestId) {
  const app = db.prepare('SELECT * FROM miniapp_mini_apps WHERE mini_app_id = ?').get(appId);
  if (!isActiveApp(app)) throw new AppError(404, 'NOT_FOUND', 'Mini-app not available.');
  const perm = requiredText(body.permissionCode, 'permissionCode', 80);
  const declared = approvedPermission(db, app.current_version_id, perm);
  if (!declared || declared.approved !== 1) throw validation('This mini-app does not request that permission.', 'permissionCode');
  if (!['grant', 'revoke'].includes(body.action)) throw validation('action must be grant or revoke.', 'action');
  const ts = nowIso();
  const existing = activeGrant(db, userId, appId, perm);

  if (body.action === 'grant') {
    if (existing) return { status: 200, body: { permissionCode: perm, granted: true, changed: false } };
    db.prepare(`INSERT INTO miniapp_user_permission_grants
      (grant_id, user_id, mini_app_id, permission_code, granted_at, grant_source, purpose_snapshot)
      VALUES (?, ?, ?, ?, ?, 'user', ?)`).run(randomUUID(), userId, appId, perm, ts, declared.requested_purpose);
    recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId, action: 'miniapp.permission_granted',
      entity: appId, detail: { permission: perm }, requestId });
    return { status: 201, body: { permissionCode: perm, granted: true, changed: true } };
  }
  if (!existing) return { status: 200, body: { permissionCode: perm, granted: false, changed: false } };
  db.prepare('UPDATE miniapp_user_permission_grants SET revoked_at = ? WHERE grant_id = ?').run(ts, existing.grant_id);
  recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId, action: 'miniapp.permission_revoked',
    entity: appId, detail: { permission: perm }, requestId });
  return { status: 200, body: { permissionCode: perm, granted: false, changed: true } };
}

export function listGrants(db, userId) {
  const rows = db.prepare(`SELECT g.mini_app_id, a.display_name, g.permission_code, g.granted_at, g.purpose_snapshot
    FROM miniapp_user_permission_grants g JOIN miniapp_mini_apps a ON a.mini_app_id = g.mini_app_id
    WHERE g.user_id = ? AND g.revoked_at IS NULL ORDER BY a.display_name, g.permission_code`).all(userId);
  return { status: 200, body: { grants: rows.map((r) => ({ miniAppId: r.mini_app_id, miniAppName: r.display_name,
    permissionCode: r.permission_code, grantedAt: r.granted_at, purpose: r.purpose_snapshot })) } };
}

// ---- bridge (ADR-004, BR-010/011) ----

function audit(db, { appId, versionId, userId, perm, method, decision, reason, requestId }) {
  db.prepare(`INSERT INTO miniapp_bridge_audit_events
    (bridge_audit_event_id, mini_app_id, mini_app_version_id, user_id, permission_code, method_code, decision,
     denial_reason_code, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(randomUUID(), appId, versionId ?? null, userId, perm ?? null, method, decision, reason ?? null, requestId, nowIso());
}

const METHODS = {
  'profile.getName': { permission: 'profile.name', run: (db, userId) => ({ displayName: readProfile(db, userId).displayName }) },
  'city.getDefault': { permission: 'city.default', run: (db, userId) => {
    const id = getDefaultCityId(db, userId);
    const c = id ? db.prepare('SELECT code, name FROM ref_cities WHERE city_id = ?').get(id) : null;
    return { defaultCity: c ? { code: c.code, name: c.name } : null };
  } },
  'directory.getLinkedRecord': { permission: 'directory.record', run: (db, userId, app) => {
    const detail = readDetail(db, app.linked_record_id);
    if (!detail || !PUBLIC_STATUSES.includes(detail.status)) throw Object.assign(new Error('NOT_AVAILABLE'), { reason: 'NOT_AVAILABLE' });
    return { record: detail };
  } },
  'notifications.send': { permission: 'notifications.send', run: (db, userId, app, body) => {
    if (!hasConsent(db, userId, 'notifications')) throw Object.assign(new Error('CONSENT_REQUIRED'), { reason: 'CONSENT_REQUIRED' });
    const since = new Date(Date.now() - 3600_000).toISOString();
    const sent = db.prepare(`SELECT COUNT(*) AS n FROM miniapp_bridge_audit_events
      WHERE user_id = ? AND mini_app_id = ? AND method_code = 'notifications.send' AND decision = 'allowed' AND created_at >= ?`)
      .get(userId, app.mini_app_id, since).n;
    if (sent >= NOTIFICATION_LIMIT_PER_HOUR) throw Object.assign(new Error('RATE_LIMITED'), { reason: 'RATE_LIMITED' });
    const message = requiredText(body.message, 'message', 280);
    return { accepted: true, delivery: 'channel_pending', length: message.length };
  } },
  'location.current': { permission: 'location.current', run: () => ({
    accepted: true, note: 'Location is supplied by the device at request time and is not stored.' }) },
};

export function bridgeCall(db, userId, appId, method, body, requestId) {
  const app = db.prepare('SELECT * FROM miniapp_mini_apps WHERE mini_app_id = ?').get(appId);
  const deny = (reason, perm, status = 403) => {
    audit(db, { appId, versionId: app?.current_version_id, userId, perm, method, decision: 'denied', reason, requestId });
    throw new AppError(status, reason, 'Request denied.');
  };
  // 1. The app is approved and not suspended or removed (FR-M5-018).
  if (!isActiveApp(app)) deny('APP_NOT_ACTIVE', null, 404);
  const def = METHODS[method];
  if (!def) deny('UNKNOWN_METHOD', null, 404);
  // 2. The permission is declared and approved in the current version (FR-M5-019).
  const declared = approvedPermission(db, app.current_version_id, def.permission);
  if (!declared || declared.approved !== 1) deny('PERMISSION_NOT_DECLARED', def.permission);
  // 3. The user has granted it and not revoked it (FR-M5-020).
  if (!activeGrant(db, userId, appId, def.permission)) deny('PERMISSION_NOT_GRANTED', def.permission);
  // 4. Method-specific checks, then the call itself.
  let result;
  try {
    result = def.run(db, userId, app, body ?? {});
  } catch (err) {
    if (err.reason) deny(err.reason, def.permission);
    throw err;
  }
  audit(db, { appId, versionId: app.current_version_id, userId, perm: def.permission, method, decision: 'allowed', requestId });
  return { status: 200, body: result };
}
