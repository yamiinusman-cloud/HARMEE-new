import { randomUUID } from 'node:crypto';
import { notAllowed, validation } from './errors.js';
import { nowIso } from './time.js';

// Platform roles. Editors are not a role: they are assigned per organization
// (directory_organization_editors) and checked with requireActiveEditor.
export const ROLES = ['verifier', 'admin', 'reviewer'];

export function hasRole(db, userId, role) {
  return !!db.prepare(`SELECT 1 FROM iam_role_assignments
    WHERE user_id = ? AND role = ? AND revoked_at IS NULL`).get(userId, role);
}

export function requireRole(db, userId, role) {
  if (!hasRole(db, userId, role)) {
    throw notAllowed('FORBIDDEN', `This action requires the ${role} role.`);
  }
}

// Bootstrap and operations use this (see src/cli/grant-role.js). Not exposed over HTTP.
export function grantRole(db, userId, role) {
  if (!ROLES.includes(role)) throw validation(`Unknown role ${role}.`, 'role');
  const user = db.prepare('SELECT 1 FROM iam_user_accounts WHERE user_id = ?').get(userId);
  if (!user) throw validation('User not found.');
  if (hasRole(db, userId, role)) return;
  db.prepare(`INSERT INTO iam_role_assignments (assignment_id, user_id, role, granted_at)
    VALUES (?, ?, ?, ?)`).run(randomUUID(), userId, role, nowIso());
}

export function requireActiveEditor(db, userId, organizationId) {
  const row = db.prepare(`SELECT 1 FROM directory_organization_editors
    WHERE user_id = ? AND organization_id = ? AND status = 'active'`).get(userId, organizationId);
  if (!row) throw notAllowed('NOT_ORGANIZATION_EDITOR', 'You are not an active editor for this organization.');
}
