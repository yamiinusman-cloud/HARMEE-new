-- Shared kernel: audit. DDD 11.2 (platform.audit_events). Schema prefix dropped for SQLite.
CREATE TABLE platform_audit_events (
  event_id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('citizen','anonymous','system','verifier','admin','operator')),
  subject_user_id TEXT,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  detail TEXT,
  request_id TEXT,
  occurred_at TEXT NOT NULL
);
CREATE INDEX ix_audit_subject ON platform_audit_events (subject_user_id, occurred_at);
