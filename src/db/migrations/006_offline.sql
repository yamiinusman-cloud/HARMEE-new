-- M4 Offline Library (DDD section 9).
CREATE TABLE offline_favorites (
  favorite_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  record_id TEXT NOT NULL REFERENCES directory_records(record_id),
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE UNIQUE INDEX uq_favorite_active ON offline_favorites (user_id, record_id) WHERE deleted_at IS NULL;

-- Private notes. Never merged into published directory data (FR-M4-020).
CREATE TABLE offline_user_notes (
  note_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  record_id TEXT NOT NULL REFERENCES directory_records(record_id),
  note_text TEXT NOT NULL CHECK (length(note_text) BETWEEN 1 AND 2000),
  base_record_version INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE TABLE offline_packages (
  package_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  package_type TEXT NOT NULL CHECK (package_type IN ('map_region','directory_subset','favorites','emergency')),
  package_name TEXT NOT NULL,
  selection TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('requested','building','ready','failed','expired','deleted')),
  estimated_size_bytes INTEGER NOT NULL,
  actual_size_bytes INTEGER,
  package_version INTEGER NOT NULL DEFAULT 1,
  checksum_sha256 TEXT,
  manifest TEXT,
  requested_at TEXT NOT NULL,
  ready_at TEXT,
  deleted_at TEXT
);
CREATE INDEX ix_packages_user ON offline_packages (user_id, status);

CREATE TABLE offline_package_items (
  package_item_id TEXT PRIMARY KEY,
  package_id TEXT NOT NULL REFERENCES offline_packages(package_id),
  item_type TEXT NOT NULL CHECK (item_type IN ('directory_record','favorite','emergency_item','map_tile_set')),
  item_reference TEXT NOT NULL,
  content_version TEXT,
  size_bytes INTEGER NOT NULL
);

CREATE TABLE offline_sync_devices (
  sync_device_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  device_installation_id TEXT NOT NULL,
  platform TEXT NOT NULL,
  app_version TEXT NOT NULL,
  last_sync_token INTEGER NOT NULL DEFAULT 0,
  last_seen_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  UNIQUE (user_id, device_installation_id)
);

-- Idempotency record for sync: a repeated client change ID is never applied twice (FR-M4-017).
CREATE TABLE offline_sync_changes (
  sync_change_id TEXT PRIMARY KEY,
  sync_device_id TEXT NOT NULL REFERENCES offline_sync_devices(sync_device_id),
  client_change_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  operation TEXT NOT NULL,
  payload TEXT,
  result_status TEXT NOT NULL CHECK (result_status IN ('accepted','duplicate','conflict','rejected')),
  result_code TEXT,
  received_at TEXT NOT NULL,
  UNIQUE (sync_device_id, client_change_id)
);
