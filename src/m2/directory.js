import { randomUUID } from 'node:crypto';
import { AppError, conflict, notAllowed, validation } from '../kernel/errors.js';
import { recordAudit } from '../kernel/audit.js';
import { nowIso } from '../kernel/time.js';
import { withTransaction } from '../db/connection.js';
import { getDefaultCityId } from '../m1/identity.js';
import { hasRole, requireActiveEditor, requireRole } from '../kernel/rbac.js';
import { effectiveStatus, PUBLIC_STATUSES, readDetail, readRecordCore } from './read.js';
import { applyChanges } from './records.js';
import { classifyRisk, normalizeChanges, REPORT_TYPES, requiredText } from './policy.js';

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function parsePaging(q) {
  const rawLimit = q.get('limit');
  const rawOffset = q.get('offset');
  const limit = rawLimit === null ? 20 : Number(rawLimit);
  const offset = rawOffset === null ? 0 : Number(rawOffset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw validation('limit must be an integer from 1 to 50.', 'limit');
  if (!Number.isInteger(offset) || offset < 0) throw validation('offset must be a non-negative integer.', 'offset');
  return { limit, offset };
}

// BR-001 and BR-002: explicit city wins; otherwise the user's default city; anonymous users must name a city.
function resolveFilterCity(db, userId, q) {
  const code = q.get('city');
  if (code) {
    const city = db.prepare('SELECT city_id, code, name FROM ref_cities WHERE code = ? AND is_active = 1').get(code);
    if (!city) throw validation('Unknown city.', 'city');
    return { city, filterSource: 'explicit' };
  }
  const defaultCityId = userId ? getDefaultCityId(db, userId) : null;
  if (defaultCityId) {
    const city = db.prepare('SELECT city_id, code, name FROM ref_cities WHERE city_id = ?').get(defaultCityId);
    return { city, filterSource: 'default' };
  }
  throw new AppError(400, 'CITY_REQUIRED', 'Provide a city to search.', { field: 'city' });
}

export function searchRecords(db, userId, q) {
  const { city, filterSource } = resolveFilterCity(db, userId, q);
  const { limit, offset } = parsePaging(q);
  const category = q.get('category');
  const subcity = q.get('subcity');
  const text = q.get('q')?.trim();

  let where = `r.city_id = ? AND r.status IN ('published','stale')`;
  const params = [city.city_id];
  if (category) { where += ' AND c.code = ?'; params.push(category); }
  if (subcity) { where += ' AND s.code = ?'; params.push(subcity); }
  if (text) {
    const like = `%${escapeLike(text.toLowerCase())}%`;
    where += ` AND (lower(r.record_name) LIKE ? ESCAPE '\\'
                OR lower(COALESCE(r.landmark, '')) LIKE ? ESCAPE '\\'
                OR lower(COALESCE(r.street_address, '')) LIKE ? ESCAPE '\\')`;
    params.push(like, like, like);
  }

  const rows = db.prepare(`
    SELECT r.record_id, r.record_name, r.landmark, r.street_address, r.status, r.staleness_deadline,
           r.last_verified_at, r.latitude, c.code AS category_code, c.name AS category_name,
           s.code AS subcity_code, s.name AS subcity_name
    FROM directory_records r
    JOIN ref_categories c ON c.category_id = r.category_id
    LEFT JOIN ref_subcities s ON s.subcity_id = r.subcity_id
    WHERE ${where}
    ORDER BY r.record_name, r.record_id
    LIMIT ? OFFSET ?`).all(...params, limit, offset);

  const now = nowIso();
  const items = rows.map((r) => {
    const status = effectiveStatus(r, now);
    return {
      recordId: r.record_id,
      name: r.record_name,
      category: { code: r.category_code, name: r.category_name },
      subcity: r.subcity_code ? { code: r.subcity_code, name: r.subcity_name } : null,
      landmark: r.landmark,
      streetAddress: r.street_address,
      effectiveStatus: status,
      staleWarning: status === 'stale',
      lastVerifiedAt: r.last_verified_at,
      stalenessDeadline: r.staleness_deadline,
      mapPinnable: r.latitude !== null,
    };
  });

  return {
    status: 200,
    body: { filteredCity: { code: city.code, name: city.name }, filterSource, limit, offset, items },
  };
}

// Drafts are visible only to the organization's active editors, verifiers, and admins.
function canSeeDraft(db, userId, organizationId) {
  if (!userId) return false;
  if (hasRole(db, userId, 'verifier') || hasRole(db, userId, 'admin')) return true;
  return !!db.prepare(`SELECT 1 FROM directory_organization_editors
    WHERE user_id = ? AND organization_id = ? AND status = 'active'`).get(userId, organizationId);
}

export function getRecord(db, recordId, userId = null) {
  const detail = readDetail(db, recordId);
  if (!detail) throw new AppError(404, 'NOT_FOUND', 'Record not found.');
  const publicView = PUBLIC_STATUSES.includes(detail.status);
  if (!publicView && !canSeeDraft(db, userId, detail.organization.id)) {
    throw new AppError(404, 'NOT_FOUND', 'Record not found.');
  }
  return { status: 200, body: { ...detail, visibility: publicView ? 'public' : 'internal' } };
}

// Organizations the user edits, with their records. Used by the editor screens.
export function myOrganizations(db, userId) {
  const orgs = db.prepare(`SELECT o.organization_id, o.display_name, o.organization_type FROM directory_organization_editors e
    JOIN directory_organizations o ON o.organization_id = e.organization_id
    WHERE e.user_id = ? AND e.status = 'active' ORDER BY o.display_name`).all(userId);
  return { status: 200, body: { organizations: orgs.map((o) => ({
    id: o.organization_id, name: o.display_name, type: o.organization_type,
    records: db.prepare(`SELECT record_id, record_name, status, version_number, is_verified, staleness_deadline
      FROM directory_records WHERE organization_id = ? ORDER BY record_name`).all(o.organization_id)
      .map((r) => ({ recordId: r.record_id, name: r.record_name, status: r.status, version: r.version_number,
        isVerified: !!r.is_verified, stalenessDeadline: r.staleness_deadline })),
  })) } };
}

export function listOrganizationsForAdmin(db, adminId) {
  requireRole(db, adminId, 'admin');
  const rows = db.prepare(`SELECT o.organization_id, o.display_name, o.organization_type, o.status,
      (SELECT COUNT(*) FROM directory_records r WHERE r.organization_id = o.organization_id) AS record_count
    FROM directory_organizations o ORDER BY o.display_name`).all();
  return { status: 200, body: { organizations: rows.map((o) => ({ id: o.organization_id, name: o.display_name,
    type: o.organization_type, status: o.status, recordCount: o.record_count })) } };
}

// Low-risk changes apply immediately (FR-M2-017). Any high-risk field holds the whole
// submission for verifier approval (FR-M2-018, BR-006).
export function submitUpdate(db, userId, recordId, body, requestId) {
  const core = readRecordCore(db, recordId);
  if (!core) throw new AppError(404, 'NOT_FOUND', 'Record not found.');
  requireActiveEditor(db, userId, core.org_id);

  if (!Number.isInteger(body.baseVersion)) throw validation('baseVersion is required.', 'baseVersion');
  if (body.baseVersion !== core.version_number) {
    throw conflict('VERSION_CONFLICT', `Record is at version ${core.version_number}; resubmit against the current version.`);
  }
  const changes = normalizeChanges(body.changes);
  const risk = classifyRisk(Object.keys(changes));
  const ts = nowIso();
  const submissionId = randomUUID();

  if (risk === 'low') {
    withTransaction(db, () => {
      applyChanges(db, recordId, changes, userId, 'editor_low_risk_update');
      db.prepare(`INSERT INTO directory_record_update_submissions
        (update_submission_id, record_id, submitted_by_user_id, base_version_number, proposed_changes,
         risk_class, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'low', 'auto_accepted', ?, ?)`)
        .run(submissionId, recordId, userId, core.version_number, JSON.stringify(changes), ts, ts);
      recordAudit(db, { actorId: userId, actorType: 'operator', subjectUserId: null,
        action: 'record.auto_accepted', entity: recordId, detail: { fields: Object.keys(changes) }, requestId });
    });
    return { status: 200, body: { updateSubmissionId: submissionId, status: 'auto_accepted', riskClass: 'low' } };
  }

  db.prepare(`INSERT INTO directory_record_update_submissions
    (update_submission_id, record_id, submitted_by_user_id, base_version_number, proposed_changes,
     risk_class, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'high', 'pending_verification', ?, ?)`)
    .run(submissionId, recordId, userId, core.version_number, JSON.stringify(changes), ts, ts);
  recordAudit(db, { actorId: userId, actorType: 'operator', action: 'record.update_submitted',
    entity: recordId, detail: { fields: Object.keys(changes) }, requestId });
  return { status: 202, body: { updateSubmissionId: submissionId, status: 'pending_verification', riskClass: 'high' } };
}

export function submitReport(db, userId, recordId, body, requestId) {
  const core = readRecordCore(db, recordId);
  if (!core || !PUBLIC_STATUSES.includes(core.status)) throw new AppError(404, 'NOT_FOUND', 'Record not found.');
  if (!REPORT_TYPES.includes(body.reportType)) throw validation('reportType is not recognized.', 'reportType');
  const description = requiredText(body.description, 'description', 2000, 10);
  const id = randomUUID();
  const ts = nowIso();
  db.prepare(`INSERT INTO directory_citizen_reports
    (report_id, record_id, reported_by_user_id, report_type, description, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'submitted', ?, ?)`).run(id, recordId, userId, body.reportType, description, ts, ts);
  recordAudit(db, { actorId: userId, actorType: 'citizen', action: 'report.submitted', entity: recordId,
    detail: { reportType: body.reportType }, requestId });
  return { status: 201, body: { reportId: id, status: 'submitted' } };
}

export function submitClaim(db, userId, body, requestId) {
  const recordId = requiredText(body.recordId, 'recordId', 64);
  const core = readRecordCore(db, recordId);
  if (!core) throw new AppError(404, 'NOT_FOUND', 'Record not found.');
  const evidenceNote = requiredText(body.evidenceNote, 'evidenceNote', 2000, 10);

  const alreadyEditor = db.prepare(`SELECT 1 FROM directory_organization_editors
    WHERE user_id = ? AND organization_id = ? AND status = 'active'`).get(userId, core.org_id);
  if (alreadyEditor) throw conflict('ALREADY_EDITOR', 'You already edit this organization.');

  const open = db.prepare(`SELECT 1 FROM directory_claims WHERE submitted_by_user_id = ? AND organization_id = ?
    AND status IN ('submitted','under_review','more_information_required')`).get(userId, core.org_id);
  if (open) throw conflict('CLAIM_ALREADY_OPEN', 'You already have an open claim for this organization.');

  const id = randomUUID();
  const ts = nowIso();
  db.prepare(`INSERT INTO directory_claims
    (claim_id, organization_id, record_id, submitted_by_user_id, status, evidence_note, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'submitted', ?, ?, ?)`).run(id, core.org_id, recordId, userId, evidenceNote, ts, ts);
  recordAudit(db, { actorId: userId, actorType: 'citizen', action: 'claim.submitted', entity: core.org_id,
    detail: { recordId }, requestId });
  return { status: 201, body: { claimId: id, status: 'submitted' } };
}

export { notAllowed };
