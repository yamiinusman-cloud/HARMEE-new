import { randomUUID } from 'node:crypto';
import { nowIso } from './time.js';

// Append-only audit of personal-data reads/writes and privileged decisions.
export function recordAudit(db, {
  actorId = null,
  actorType,
  subjectUserId = null,
  action,
  entity,
  detail = null,
  requestId = null,
}) {
  db.prepare(`
    INSERT INTO platform_audit_events
      (event_id, actor_id, actor_type, subject_user_id, action, entity, detail, request_id, occurred_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(), actorId, actorType, subjectUserId, action, entity,
    detail === null ? null : JSON.stringify(detail), requestId, nowIso(),
  );
}
