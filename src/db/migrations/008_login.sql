-- One-time sign-in codes. Only a hash is stored. Codes expire and lock after repeated failures.
CREATE TABLE iam_login_codes (
  code_id TEXT PRIMARY KEY,
  contact TEXT NOT NULL,
  contact_type TEXT NOT NULL CHECK (contact_type IN ('email','phone')),
  code_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  consumed_at TEXT
);
CREATE INDEX ix_login_contact ON iam_login_codes (contact, created_at);
