import { randomUUID } from 'node:crypto';
import { AppError, notAllowed, validation } from '../kernel/errors.js';
import { recordAudit } from '../kernel/audit.js';
import { nowIso } from '../kernel/time.js';
import { withTransaction } from '../db/connection.js';
import { hasRole, requireRole } from '../kernel/rbac.js';
import { resolveAddress } from '../m1/identity.js';
import { insertVersion, writeChanges } from './records.js';
import { normalizeChanges, optionalText, ORGANIZATION_TYPES, requiredText } from './policy.js';

// Admin functions create organizations and draft records. Publication is a verifier action.

export function createOrganization(db, adminId, body, requestId) {
  requireRole(db, adminId, 'admin');
  const displayName = requiredText(body.displayName, 'displayName', 240);
  const legalName = optionalText(body.legalName, 'legalName', 240);
  if (!ORGANIZATION_TYPES.includes(body.organizationType)) {
    throw validation('organizationType is not recognized.', 'organizationType');
  }
  const id = randomUUID();
  const ts = nowIso();
  db.prepare(`INSERT INTO directory_organizations
    (organization_id, legal_name, display_name, organization_type, description, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`)
    .run(id, legalName, displayName, body.organizationType, optionalText(body.description, 'description', 4000), ts, ts);
  recordAudit(db, { actorId: adminId, actorType: 'admin', action: 'organization.created', entity: id, requestId });
  return { status: 201, body: { organizationId: id } };
}

export function createRecord(db, adminId, organizationId, body, requestId) {
  requireRole(db, adminId, 'admin');
  const org = db.prepare('SELECT status FROM directory_organizations WHERE organization_id = ?').get(organizationId);
  if (!org) throw new AppError(404, 'NOT_FOUND', 'Organization not found.');
  if (org.status !== 'active') throw notAllowed('ORGANIZATION_INACTIVE', 'Organization is not active.');

  const name = requiredText(body.recordName, 'recordName', 240);
  const category = db.prepare('SELECT category_id FROM ref_categories WHERE code = ? AND is_active = 1').get(body.categoryCode);
  if (!category) throw validation('Unknown category.', 'categoryCode');

  const cityRow = db.prepare(`SELECT r.code AS region_code FROM ref_cities c
    JOIN ref_regions r ON r.region_id = c.region_id WHERE c.code = ? AND c.is_active = 1`).get(body.cityCode);
  if (!cityRow) throw validation('Unknown city.', 'cityCode');
  const address = resolveAddress(db, {
    regionCode: cityRow.region_code, cityCode: body.cityCode,
    subcityCode: body.subcityCode, kebeleCode: body.kebeleCode,
  });

  const details = body.details && Object.keys(body.details).length > 0 ? normalizeChanges(body.details) : {};
  const id = randomUUID();
  const ts = nowIso();

  withTransaction(db, () => {
    db.prepare(`INSERT INTO directory_records
      (record_id, organization_id, record_name, category_id, region_id, city_id, subcity_id, kebele_id,
       status, is_verified, created_at, updated_at, version_number)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', 0, ?, ?, 1)`)
      .run(id, organizationId, name, category.category_id, address.regionId, address.cityId,
        address.subcityId, address.kebeleId, ts, ts);
    if (Object.keys(details).length > 0) writeChanges(db, id, details);
    insertVersion(db, id, 'record_created', adminId);
    recordAudit(db, { actorId: adminId, actorType: 'admin', action: 'record.created', entity: id, requestId });
  });
  return { status: 201, body: { recordId: id, status: 'draft', version: 1 } };
}
