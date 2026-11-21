-- M1 Identity and Location Defaults (DDD sections 6.1-6.7).
CREATE TABLE iam_user_accounts (
  user_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  email TEXT,
  phone_e164 TEXT,
  account_status TEXT NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active','pending','suspended','deletion_pending','deleted')),
  preferred_locale TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE UNIQUE INDEX uq_user_email_lower ON iam_user_accounts (lower(email)) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX uq_user_phone ON iam_user_accounts (phone_e164) WHERE phone_e164 IS NOT NULL;

CREATE TABLE iam_sessions (
  session_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX ix_sessions_user ON iam_sessions (user_id);

CREATE TABLE personal_user_addresses (
  address_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  address_type TEXT NOT NULL CHECK (address_type IN ('registration','current')),
  region_id TEXT NOT NULL REFERENCES ref_regions(region_id),
  city_id TEXT NOT NULL REFERENCES ref_cities(city_id),
  subcity_id TEXT REFERENCES ref_subcities(subcity_id),
  kebele_id TEXT REFERENCES ref_kebeles(kebele_id),
  landmark TEXT CHECK (landmark IS NULL OR length(landmark) <= 300),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE UNIQUE INDEX uq_user_active_address_type
  ON personal_user_addresses (user_id, address_type) WHERE is_active = 1;

CREATE TABLE personal_user_preferences (
  user_id TEXT PRIMARY KEY REFERENCES iam_user_accounts(user_id),
  default_city_id TEXT NOT NULL REFERENCES ref_cities(city_id),
  preferred_locale TEXT,
  offline_storage_cap_bytes INTEGER NOT NULL DEFAULT 1610612736 CHECK (offline_storage_cap_bytes >= 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE personal_default_city_events (
  event_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  old_city_id TEXT REFERENCES ref_cities(city_id),
  new_city_id TEXT NOT NULL REFERENCES ref_cities(city_id),
  changed_at TEXT NOT NULL,
  change_source TEXT NOT NULL CHECK (change_source IN ('signup','user','support','migration')),
  request_id TEXT
);

CREATE TABLE personal_consent_records (
  consent_record_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  purpose_code TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('granted','denied','revoked')),
  decided_at TEXT NOT NULL,
  source TEXT NOT NULL,
  metadata TEXT
);
CREATE INDEX ix_consent_user_purpose ON personal_consent_records (user_id, purpose_code, decided_at);

CREATE TABLE personal_data_subject_requests (
  request_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  request_type TEXT NOT NULL CHECK (request_type IN ('export','deletion')),
  status TEXT NOT NULL CHECK (status IN ('received','in_progress','completed','rejected')),
  created_at TEXT NOT NULL,
  completed_at TEXT,
  notes TEXT
);
