import { randomUUID } from 'node:crypto';
import { AppError, conflict, notAllowed, validation } from '../kernel/errors.js';
import { recordAudit } from '../kernel/audit.js';
import { addDaysIso, nowIso } from '../kernel/time.js';
import { withTransaction } from '../db/connection.js';
import { requireRole } from '../kernel/rbac.js';
import { readRecordCore } from './read.js';
import { applyChanges, insertVersion } from './records.js';
import { requiredText, SOURCE_TYPES } from './policy.js';
import { logChange } from '../kernel/changelog.js';

const VERIFY_OUTCOMES = ['verified', 'rejected', 'needs_follow_up'];

function reviewNote(body, required) {
  if (!required && (body.reviewNote === undefined || body.reviewNote === null)) return null;
  return requiredText(body.reviewNote, 'reviewNote', 1000, 5);
}

export function getUpdate(db, verifierId, updateId) {
  requireRole(db, verifierId, 'verifier');
  const u = db.prepare(`SELECT u.*, r.record_name, r.version_number AS current_version
    FROM directory_record_update_submissions u JOIN directory_records r ON r.record_id = u.record_id
    WHERE u.update_submission_id = ?`).get(updateId);
  if (!u) throw new AppError(404, 'NOT_FOUND', 'Update not found.');
  return { status: 200, body: { updateSubmissionId: u.update_submission_id, recordId: u.record_id,
    recordName: u.record_name, status: u.status, riskClass: u.risk_class, baseVersion: u.base_version_number,
    currentVersion: u.current_version, proposedChanges: JSON.parse(u.proposed_changes), createdAt: u.created_at } };
}

export function getQueue(db, verifierId) {
  requireRole(db, verifierId, 'verifier');
  const now = nowIso();
  const records = db.prepare(`SELECT record_id, record_name, status, staleness_deadline FROM directory_records
    WHERE status = 'draft' OR (status IN ('published','stale') AND staleness_deadline < ?)
    ORDER BY updated_at LIMIT 50`).all(now);
  const updates = db.prepare(`SELECT u.update_submission_id, u.record_id, u.risk_class, u.created_at, r.record_name
    FROM directory_record_update_submissions u JOIN directory_records r ON r.record_id = u.record_id
    WHERE u.status = 'pending_verification' ORDER BY u.created_at LIMIT 50`).all();
  const reports = db.prepare(`SELECT c.report_id, c.record_id, c.report_type, c.description, c.created_at, r.record_name
    FROM directory_citizen_reports c JOIN directory_records r ON r.record_id = c.record_id
    WHERE c.status IN ('submitted','triaged') ORDER BY c.created_at LIMIT 50`).all();
  const claims = db.prepare(`SELECT c.claim_id, c.organization_id, c.record_id, c.status, c.evidence_note, c.created_at,
      o.display_name AS organization_name
    FROM directory_claims c JOIN directory_organizations o ON o.organization_id = c.organization_id
    WHERE c.status IN ('submitted','under_review','more_information_required') ORDER BY c.created_at LIMIT 50`).all();
  return { status: 200, body: { records, updates, reports, claims } };
}

// Verifying a record is the only path to publication (BR-003, FR-M2-004).
export function verifyRecord(db, verifierId, recordId, body, requestId) {
  requireRole(db, verifierId, 'verifier');
  const core = readRecordCore(db, recordId);
  if (!core) throw new AppError(404, 'NOT_FOUND', 'Record not found.');
  if (!VERIFY_OUTCOMES.includes(body.outcome)) throw validation('outcome must be verified, rejected, or needs_follow_up.', 'outcome');
  if (core.status === 'suspended') throw conflict('INVALID_STATE', 'A suspended record cannot be verified.');
  const evidenceSummary = requiredText(body.evidenceSummary, 'evidenceSummary', 2000, 10);
  const ts = nowIso();

  if (body.outcome !== 'verified') {
    db.prepare(`INSERT INTO directory_verification_events
      (verification_event_id, record_id, verifier_user_id, outcome, evidence_summary, verified_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(randomUUID(), recordId, verifierId, body.outcome, evidenceSummary, ts);
    recordAudit(db, { actorId: verifierId, actorType: 'verifier', action: 'record.verification_outcome',
      entity: recordId, detail: { outcome: body.outcome }, requestId });
    return { status: 200, body: { outcome: body.outcome, status: core.status } };
  }

  if (!SOURCE_TYPES.includes(body.sourceType)) throw validation('sourceType is not recognized.', 'sourceType');
  const deadline = addDaysIso(core.staleness_days);
  const confirmLocation = body.locationVerified === true;

  withTransaction(db, () => {
    db.prepare(`INSERT INTO directory_verification_events
      (verification_event_id, record_id, verifier_user_id, outcome, verified_fields, evidence_summary,
       source_type, verified_at, next_staleness_deadline)
      VALUES (?, ?, ?, 'verified', ?, ?, ?, ?, ?)`)
      .run(randomUUID(), recordId, verifierId, JSON.stringify(['record']), evidenceSummary,
        body.sourceType, ts, deadline);

    db.prepare(`UPDATE directory_records SET is_verified = 1, last_verified_at = ?, verified_by_user_id = ?,
        staleness_deadline = ?, status = 'published', published_at = COALESCE(published_at, ?), updated_at = ?,
        location_quality = CASE WHEN ? = 1 AND latitude IS NOT NULL THEN 'verified' ELSE location_quality END
      WHERE record_id = ?`)
      .run(ts, verifierId, deadline, ts, ts, confirmLocation ? 1 : 0, recordId);

    db.prepare('UPDATE directory_records SET version_number = version_number + 1 WHERE record_id = ?').run(recordId);
    insertVersion(db, recordId, 'verified', verifierId);
    logChange(db, 'directory_record', recordId);
    recordAudit(db, { actorId: verifierId, actorType: 'verifier', action: 'record.verified', entity: recordId,
      detail: { sourceType: body.sourceType, locationVerified: confirmLocation }, requestId });
  });

  return { status: 200, body: { status: 'published', lastVerifiedAt: ts, stalenessDeadline: deadline } };
}

// Approving a high-risk update applies it and, for a live record, also refreshes verification.
export function decideUpdate(db, verifierId, updateId, body, requestId) {
  requireRole(db, verifierId, 'verifier');
  const upd = db.prepare('SELECT * FROM directory_record_update_submissions WHERE update_submission_id = ?').get(updateId);
  if (!upd) throw new AppError(404, 'NOT_FOUND', 'Update not found.');
  if (upd.status !== 'pending_verification') throw conflict('INVALID_STATE', 'This update is not awaiting review.');
  if (upd.submitted_by_user_id === verifierId) throw notAllowed('SELF_REVIEW_NOT_ALLOWED', 'You cannot review your own submission.');
  if (!['approve', 'reject'].includes(body.decision)) throw validation('decision must be approve or reject.', 'decision');
  const note = reviewNote(body, body.decision === 'reject');
  const ts = nowIso();

  if (body.decision === 'reject') {
    db.prepare(`UPDATE directory_record_update_submissions SET status = 'rejected', reviewed_by_user_id = ?,
      reviewed_at = ?, review_note = ?, updated_at = ? WHERE update_submission_id = ?`)
      .run(verifierId, ts, note, ts, updateId);
    recordAudit(db, { actorId: verifierId, actorType: 'verifier', action: 'record.update_rejected',
      entity: upd.record_id, detail: { updateId }, requestId });
    return { status: 200, body: { status: 'rejected' } };
  }

  const core = readRecordCore(db, upd.record_id);
  if (core.version_number !== upd.base_version_number) {
    throw conflict('VERSION_CONFLICT', 'The record changed after this update was submitted; the submitter must resubmit.');
  }
  const changes = JSON.parse(upd.proposed_changes);
  const live = ['published', 'stale'].includes(core.status);

  withTransaction(db, () => {
    applyChanges(db, upd.record_id, changes, verifierId, 'update_approved');
    db.prepare(`UPDATE directory_record_update_submissions SET status = 'approved', reviewed_by_user_id = ?,
      reviewed_at = ?, review_note = ?, updated_at = ? WHERE update_submission_id = ?`)
      .run(verifierId, ts, note, ts, updateId);
    if (live) {
      const deadline = addDaysIso(core.staleness_days);
      db.prepare(`INSERT INTO directory_verification_events
        (verification_event_id, record_id, verifier_user_id, outcome, verified_fields, evidence_summary,
         source_type, verified_at, next_staleness_deadline)
        VALUES (?, ?, ?, 'verified', ?, ?, 'organization_submission', ?, ?)`)
        .run(randomUUID(), upd.record_id, verifierId, JSON.stringify(Object.keys(changes)),
          `Approved high-risk update ${updateId}`, ts, deadline);
      db.prepare(`UPDATE directory_records SET last_verified_at = ?, verified_by_user_id = ?,
        staleness_deadline = ?, status = 'published', updated_at = ? WHERE record_id = ?`)
        .run(ts, verifierId, deadline, ts, upd.record_id);
    }
    recordAudit(db, { actorId: verifierId, actorType: 'verifier', action: 'record.update_approved',
      entity: upd.record_id, detail: { updateId, fields: Object.keys(changes) }, requestId });
  });
  return { status: 200, body: { status: 'approved' } };
}

export function decideReport(db, verifierId, reportId, body, requestId) {
  requireRole(db, verifierId, 'verifier');
  const rep = db.prepare('SELECT * FROM directory_citizen_reports WHERE report_id = ?').get(reportId);
  if (!rep) throw new AppError(404, 'NOT_FOUND', 'Report not found.');
  if (!['submitted', 'triaged'].includes(rep.status)) throw conflict('INVALID_STATE', 'This report is already resolved.');
  const map = { confirm: 'confirmed', not_confirmed: 'not_confirmed', close: 'closed' };
  if (!map[body.decision]) throw validation('decision must be confirm, not_confirmed, or close.', 'decision');
  const note = reviewNote(body, body.decision !== 'confirm');
  const ts = nowIso();
  // A report never changes the published record (FR-M2-022, BR-005). Confirmation only
  // records the outcome; a verifier updates the record through the normal path.
  db.prepare(`UPDATE directory_citizen_reports SET status = ?, assigned_verifier_user_id = ?,
    resolution_note = ?, resolved_at = ?, updated_at = ? WHERE report_id = ?`)
    .run(map[body.decision], verifierId, note, ts, ts, reportId);
  recordAudit(db, { actorId: verifierId, actorType: 'verifier', action: 'report.resolved', entity: rep.record_id,
    detail: { reportId, outcome: map[body.decision] }, requestId });
  return { status: 200, body: { status: map[body.decision] } };
}

export function decideClaim(db, verifierId, claimId, body, requestId) {
  requireRole(db, verifierId, 'verifier');
  const claim = db.prepare('SELECT * FROM directory_claims WHERE claim_id = ?').get(claimId);
  if (!claim) throw new AppError(404, 'NOT_FOUND', 'Claim not found.');
  if (!['submitted', 'under_review', 'more_information_required'].includes(claim.status)) {
    throw conflict('INVALID_STATE', 'This claim is already decided.');
  }
  if (claim.submitted_by_user_id === verifierId) throw notAllowed('SELF_REVIEW_NOT_ALLOWED', 'You cannot review your own claim.');
  const decisions = { approve: 'approved', reject: 'rejected', more_information_required: 'more_information_required' };
  if (!decisions[body.decision]) throw validation('decision must be approve, reject, or more_information_required.', 'decision');
  const note = reviewNote(body, body.decision !== 'approve');
  const ts = nowIso();

  withTransaction(db, () => {
    db.prepare(`UPDATE directory_claims SET status = ?, reviewed_by_user_id = ?, reviewed_at = ?, review_note = ?,
      updated_at = ? WHERE claim_id = ?`).run(decisions[body.decision], verifierId, ts, note, ts, claimId);
    if (body.decision === 'approve') {
      db.prepare(`INSERT INTO directory_organization_editors
        (organization_editor_id, organization_id, user_id, assigned_by_user_id, status, assigned_at)
        VALUES (?, ?, ?, ?, 'active', ?)`).run(randomUUID(), claim.organization_id, claim.submitted_by_user_id, verifierId, ts);
    }
    recordAudit(db, { actorId: verifierId, actorType: 'verifier', action: 'claim.decided', entity: claim.organization_id,
      detail: { claimId, outcome: decisions[body.decision] }, requestId });
  });
  return { status: 200, body: { status: decisions[body.decision] } };
}
