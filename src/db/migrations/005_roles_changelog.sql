-- Adds the mini-app reviewer role (SRS FR-SH-001) by rebuilding the role table,
-- since SQLite cannot alter a CHECK constraint in place.
CREATE TABLE iam_role_assignments_new (
  assignment_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  role TEXT NOT NULL CHECK (role IN ('verifier','admin','reviewer')),
  granted_at TEXT NOT NULL,
  revoked_at TEXT
);
INSERT INTO iam_role_assignments_new SELECT * FROM iam_role_assignments;
DROP TABLE iam_role_assignments;
ALTER TABLE iam_role_assignments_new RENAME TO iam_role_assignments;
CREATE UNIQUE INDEX uq_role_active ON iam_role_assignments (user_id, role) WHERE revoked_at IS NULL;

-- Monotonic change feed for offline sync (DDD 9.7: sequence-backed change log).
CREATE TABLE platform_change_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);
CREATE INDEX ix_change_entity ON platform_change_log (entity_type, entity_id);
