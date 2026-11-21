-- Message outbox. Bodies are stored with one-time codes redacted (see src/kernel/notify.js).
CREATE TABLE notify_outbox (
  outbox_id TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('sms','email')),
  recipient_masked TEXT NOT NULL,
  locale TEXT NOT NULL,
  body_redacted TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent','failed','no_provider','dev_not_sent')),
  error_code TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX ix_outbox_created ON notify_outbox (created_at);
