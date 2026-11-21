import { nowIso } from './time.js';

// Appends to the sync change feed. Callers hold their own transaction.
export function logChange(db, entityType, entityId) {
  db.prepare('INSERT INTO platform_change_log (entity_type, entity_id, occurred_at) VALUES (?, ?, ?)')
    .run(entityType, entityId, nowIso());
}
