-- M5 Mini-App Platform (DDD section 10).
CREATE TABLE miniapp_permission_catalog (
  permission_code TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  description TEXT NOT NULL,
  risk_level TEXT NOT NULL CHECK (risk_level IN ('low','medium','high')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL
);
INSERT INTO miniapp_permission_catalog (permission_code, display_name, description, risk_level, is_active, created_at) VALUES
  ('profile.name', 'Display name', 'Your display name in the mini-app.', 'medium', 1, '2026-11-21T00:00:00.000Z'),
  ('location.current', 'Current location', 'Device location at the moment you use the mini-app. Not stored.', 'high', 1, '2026-11-21T00:00:00.000Z'),
  ('city.default', 'Default city', 'The city selected as your default in the app.', 'low', 1, '2026-11-21T00:00:00.000Z'),
  ('directory.record', 'Linked directory record', 'Public information about the organization this mini-app belongs to.', 'low', 1, '2026-11-21T00:00:00.000Z'),
  ('notifications.send', 'Notifications', 'Send you a notification. Rate-limited; needs your notifications consent.', 'medium', 1, '2026-11-21T00:00:00.000Z');

CREATE TABLE miniapp_mini_apps (
  mini_app_id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  organization_id TEXT NOT NULL REFERENCES directory_organizations(organization_id),
  linked_record_id TEXT NOT NULL REFERENCES directory_records(record_id),
  display_name TEXT NOT NULL,
  short_description TEXT,
  operator_contact TEXT NOT NULL,
  support_route TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('submitted','approved','rejected','suspended','removed')),
  current_version_id TEXT,
  submitted_by_user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  suspended_reason TEXT,
  deletion_due_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE miniapp_versions (
  mini_app_version_id TEXT PRIMARY KEY,
  mini_app_id TEXT NOT NULL REFERENCES miniapp_mini_apps(mini_app_id),
  version_number INTEGER NOT NULL,
  manifest TEXT NOT NULL,
  data_retention_statement TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('submitted','approved','rejected','retired')),
  submitted_by_user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  submitted_at TEXT NOT NULL,
  approved_at TEXT,
  UNIQUE (mini_app_id, version_number)
);

CREATE TABLE miniapp_version_permissions (
  mini_app_version_id TEXT NOT NULL REFERENCES miniapp_versions(mini_app_version_id),
  permission_code TEXT NOT NULL REFERENCES miniapp_permission_catalog(permission_code),
  requested_purpose TEXT NOT NULL,
  approved INTEGER NOT NULL DEFAULT 0 CHECK (approved IN (0,1)),
  review_note TEXT,
  PRIMARY KEY (mini_app_version_id, permission_code)
);

CREATE TABLE miniapp_service_areas (
  service_area_id TEXT PRIMARY KEY,
  mini_app_id TEXT NOT NULL REFERENCES miniapp_mini_apps(mini_app_id),
  city_id TEXT NOT NULL REFERENCES ref_cities(city_id),
  subcity_id TEXT REFERENCES ref_subcities(subcity_id),
  approved_by_user_id TEXT REFERENCES iam_user_accounts(user_id),
  created_at TEXT NOT NULL
);
CREATE INDEX ix_service_area_city ON miniapp_service_areas (city_id, mini_app_id);

CREATE TABLE miniapp_reviews (
  review_id TEXT PRIMARY KEY,
  mini_app_id TEXT NOT NULL REFERENCES miniapp_mini_apps(mini_app_id),
  mini_app_version_id TEXT REFERENCES miniapp_versions(mini_app_version_id),
  reviewer_user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  decision TEXT NOT NULL CHECK (decision IN ('approved','rejected','changes_requested','suspended','removed')),
  review_notes TEXT,
  created_at TEXT NOT NULL
);

-- Append-only grant history; the active grant has revoked_at IS NULL (DDD 10.7).
CREATE TABLE miniapp_user_permission_grants (
  grant_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  mini_app_id TEXT NOT NULL REFERENCES miniapp_mini_apps(mini_app_id),
  permission_code TEXT NOT NULL REFERENCES miniapp_permission_catalog(permission_code),
  granted_at TEXT NOT NULL,
  revoked_at TEXT,
  grant_source TEXT NOT NULL,
  purpose_snapshot TEXT NOT NULL
);
CREATE UNIQUE INDEX uq_grant_active ON miniapp_user_permission_grants (user_id, mini_app_id, permission_code) WHERE revoked_at IS NULL;

CREATE TABLE miniapp_bridge_audit_events (
  bridge_audit_event_id TEXT PRIMARY KEY,
  mini_app_id TEXT NOT NULL REFERENCES miniapp_mini_apps(mini_app_id),
  mini_app_version_id TEXT,
  user_id TEXT REFERENCES iam_user_accounts(user_id),
  permission_code TEXT,
  method_code TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('allowed','denied')),
  denial_reason_code TEXT,
  request_id TEXT,
  created_at TEXT NOT NULL
);
