import { randomUUID } from 'node:crypto';
import { AppError, conflict, notAllowed, validation } from '../kernel/errors.js';
import { recordAudit } from '../kernel/audit.js';
import { nowIso } from '../kernel/time.js';
import { withTransaction } from '../db/connection.js';
import { requireRole } from '../kernel/rbac.js';
import { optionalText, ORGANIZATION_TYPES, requiredText } from './policy.js';

// Organizations register themselves through an application. Only an admin can turn an
// application into a directory organization; the applicant then becomes its first editor.

const MAX_PENDING_PER_USER = 3;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[+0-9 ()-]{7,20}$/;
const URL_PATTERN = /^https?:\/\/\S{3,500}$/;

function optionalMatch(value, field, pattern, message) {
  const text = optionalText(value, field, 500);
  if (text !== null && !pattern.test(text)) throw validation(message, field);
  return text;
}

function present(row) {
  return {
    applicationId: row.application_id,
    displayName: row.display_name,
    legalName: row.legal_name,
    organizationType: row.organization_type,
    description: row.description,
    publicPhone: row.public_phone,
    publicEmail: row.public_email,
    websiteUrl: row.website_url,
    city: row.city_code ? { code: row.city_code, name: row.city_name } : null,
    applicantRole: row.applicant_role,
    evidenceNote: row.evidence_note,
    status: row.status,
    organizationId: row.organization_id,
    reviewNote: row.review_note,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    ...(row.applicant_name !== undefined ? { applicant: {
      userId: row.applicant_user_id, displayName: row.applicant_name, email: row.applicant_email, phone: row.applicant_phone,
    } } : {}),
  };
}

const SELECT = `SELECT a.*, c.code AS city_code, c.name AS city_name FROM directory_organization_applications a
  LEFT JOIN ref_cities c ON c.city_id = a.city_id`;

export function submitApplication(db, userId, body, requestId) {
  const displayName = requiredText(body.displayName, 'displayName', 240, 2);
  const legalName = optionalText(body.legalName, 'legalName', 240);
  if (!ORGANIZATION_TYPES.includes(body.organizationType)) {
    throw validation('organizationType is not recognized.', 'organizationType');
  }
  const description = optionalText(body.description, 'description', 4000);
  const publicPhone = optionalMatch(body.publicPhone, 'publicPhone', PHONE, 'Enter a valid phone number.');
  const publicEmail = optionalMatch(body.publicEmail, 'publicEmail', EMAIL, 'Enter a valid email address.');
  const websiteUrl = optionalMatch(body.websiteUrl, 'websiteUrl', URL_PATTERN, 'Website must start with http:// or https://.');
  const applicantRole = requiredText(body.applicantRole, 'applicantRole', 160, 2);
  const evidenceNote = requiredText(body.evidenceNote, 'evidenceNote', 2000, 10);
  let cityId = null;
  if (body.cityCode !== undefined && body.cityCode !== null && body.cityCode !== '') {
    const city = db.prepare('SELECT city_id FROM ref_cities WHERE code = ? AND is_active = 1').get(body.cityCode);
    if (!city) throw validation('Unknown city.', 'cityCode');
    cityId = city.city_id;
  }

  const pending = db.prepare(`SELECT display_name FROM directory_organization_applications
    WHERE applicant_user_id = ? AND status = 'pending'`).all(userId);
  if (pending.some((p) => p.display_name.toLowerCase() === displayName.toLowerCase())) {
    throw conflict('DUPLICATE_APPLICATION', 'You already have a pending application for this organization.');
  }
  if (pending.length >= MAX_PENDING_PER_USER) {
    throw conflict('TOO_MANY_PENDING', 'You have too many applications waiting for review.');
  }

  const id = randomUUID();
  const ts = nowIso();
  db.prepare(`INSERT INTO directory_organization_applications
    (application_id, applicant_user_id, display_name, legal_name, organization_type, description, public_phone,
     public_email, website_url, city_id, applicant_role, evidence_note, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`)
    .run(id, userId, displayName, legalName, body.organizationType, description, publicPhone, publicEmail,
      websiteUrl, cityId, applicantRole, evidenceNote, ts, ts);
  recordAudit(db, { actorId: userId, actorType: 'citizen', subjectUserId: userId,
    action: 'organization_application.submitted', entity: id, requestId });
  return { status: 201, body: { applicationId: id, status: 'pending' } };
}

export function myApplications(db, userId) {
  const rows = db.prepare(`${SELECT} WHERE a.applicant_user_id = ? ORDER BY a.created_at DESC`).all(userId);
  return { status: 200, body: { applications: rows.map(present) } };
}

export function listApplications(db, adminId, query) {
  requireRole(db, adminId, 'admin');
  const status = query.get('status') || 'pending';
  if (!['pending', 'approved', 'rejected', 'all'].includes(status)) {
    throw validation('status must be pending, approved, rejected, or all.', 'status');
  }
  const rows = db.prepare(`SELECT a.*, c.code AS city_code, c.name AS city_name,
      u.display_name AS applicant_name, u.email AS applicant_email, u.phone_e164 AS applicant_phone
    FROM directory_organization_applications a
    LEFT JOIN ref_cities c ON c.city_id = a.city_id
    JOIN iam_user_accounts u ON u.user_id = a.applicant_user_id
    ${status === 'all' ? '' : 'WHERE a.status = ?'} ORDER BY a.created_at ${status === 'pending' ? 'ASC' : 'DESC'}`)
    .all(...(status === 'all' ? [] : [status]));
  return { status: 200, body: { applications: rows.map(present) } };
}

export function decideApplication(db, adminId, applicationId, body, requestId) {
  requireRole(db, adminId, 'admin');
  const app = db.prepare('SELECT * FROM directory_organization_applications WHERE application_id = ?').get(applicationId);
  if (!app) throw new AppError(404, 'NOT_FOUND', 'Application not found.');
  if (app.status !== 'pending') throw conflict('INVALID_STATE', 'This application is already decided.');
  if (app.applicant_user_id === adminId) {
    throw notAllowed('SELF_REVIEW_NOT_ALLOWED', 'You cannot approve your own application.');
  }
  if (!['approve', 'reject'].includes(body.decision)) throw validation('decision must be approve or reject.', 'decision');
  const note = body.decision === 'reject'
    ? requiredText(body.reviewNote, 'reviewNote', 1000, 5)
    : optionalText(body.reviewNote, 'reviewNote', 1000);
  const ts = nowIso();

  if (body.decision === 'reject') {
    db.prepare(`UPDATE directory_organization_applications SET status = 'rejected', reviewed_by_user_id = ?,
      reviewed_at = ?, review_note = ?, updated_at = ? WHERE application_id = ?`).run(adminId, ts, note, ts, applicationId);
    recordAudit(db, { actorId: adminId, actorType: 'admin', subjectUserId: app.applicant_user_id,
      action: 'organization_application.rejected', entity: applicationId, requestId });
    return { status: 200, body: { status: 'rejected' } };
  }

  const organizationId = randomUUID();
  withTransaction(db, () => {
    db.prepare(`INSERT INTO directory_organizations
      (organization_id, legal_name, display_name, organization_type, description, public_phone, public_email,
       website_url, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`)
      .run(organizationId, app.legal_name, app.display_name, app.organization_type, app.description,
        app.public_phone, app.public_email, app.website_url, ts, ts);
    db.prepare(`INSERT INTO directory_organization_editors
      (organization_editor_id, organization_id, user_id, assigned_by_user_id, status, assigned_at)
      VALUES (?, ?, ?, ?, 'active', ?)`).run(randomUUID(), organizationId, app.applicant_user_id, adminId, ts);
    db.prepare(`UPDATE directory_organization_applications SET status = 'approved', organization_id = ?,
      reviewed_by_user_id = ?, reviewed_at = ?, review_note = ?, updated_at = ? WHERE application_id = ?`)
      .run(organizationId, adminId, ts, note, ts, applicationId);
    recordAudit(db, { actorId: adminId, actorType: 'admin', subjectUserId: app.applicant_user_id,
      action: 'organization_application.approved', entity: applicationId, detail: { organizationId }, requestId });
  });
  return { status: 200, body: { status: 'approved', organizationId } };
}
