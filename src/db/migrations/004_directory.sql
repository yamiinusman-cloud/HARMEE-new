-- M2 Information and Directory (DDD sections 7.1-7.14), plus shared role and category tables.
-- Simplifications for SQLite are noted in docs/stage-2-report.md. PostGIS geography is
-- replaced by latitude/longitude with range checks; overnight hours are not supported yet.

CREATE TABLE iam_role_assignments (
  assignment_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  role TEXT NOT NULL CHECK (role IN ('verifier','admin')),
  granted_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE UNIQUE INDEX uq_role_active ON iam_role_assignments (user_id, role) WHERE revoked_at IS NULL;

CREATE TABLE ref_categories (
  category_id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  staleness_days INTEGER NOT NULL CHECK (staleness_days > 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE directory_organizations (
  organization_id TEXT PRIMARY KEY,
  legal_name TEXT,
  display_name TEXT NOT NULL,
  organization_type TEXT NOT NULL,
  description TEXT,
  public_phone TEXT,
  public_email TEXT,
  website_url TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','suspended')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE directory_records (
  record_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES directory_organizations(organization_id),
  record_name TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES ref_categories(category_id),
  region_id TEXT NOT NULL REFERENCES ref_regions(region_id),
  city_id TEXT NOT NULL REFERENCES ref_cities(city_id),
  subcity_id TEXT REFERENCES ref_subcities(subcity_id),
  kebele_id TEXT REFERENCES ref_kebeles(kebele_id),
  street_address TEXT,
  landmark TEXT,
  latitude REAL CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude REAL CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  location_quality TEXT NOT NULL DEFAULT 'unknown' CHECK (location_quality IN ('unknown','approximate','verified')),
  public_phone TEXT,
  public_email TEXT,
  website_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending_verification','published','stale','suspended')),
  is_verified INTEGER NOT NULL DEFAULT 0 CHECK (is_verified IN (0,1)),
  last_verified_at TEXT,
  verified_by_user_id TEXT REFERENCES iam_user_accounts(user_id),
  staleness_deadline TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1,
  -- DDD 7.2: a record cannot be published unless it is verified.
  CHECK (status NOT IN ('published','stale') OR (is_verified = 1 AND last_verified_at IS NOT NULL)),
  CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CHECK (latitude IS NOT NULL OR location_quality = 'unknown')
);
CREATE INDEX ix_records_city_status ON directory_records (city_id, status);

CREATE TABLE directory_services (
  service_id TEXT PRIMARY KEY,
  record_id TEXT NOT NULL REFERENCES directory_records(record_id),
  service_name TEXT NOT NULL,
  description TEXT,
  availability_note TEXT,
  required_documents_note TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX ix_services_record ON directory_services (record_id);

CREATE TABLE directory_opening_hours (
  opening_hours_id TEXT PRIMARY KEY,
  record_id TEXT NOT NULL REFERENCES directory_records(record_id),
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  is_closed INTEGER NOT NULL DEFAULT 0 CHECK (is_closed IN (0,1)),
  opens_at TEXT CHECK (opens_at IS NULL OR opens_at GLOB '[0-2][0-9]:[0-5][0-9]'),
  closes_at TEXT CHECK (closes_at IS NULL OR closes_at GLOB '[0-2][0-9]:[0-5][0-9]'),
  CHECK (is_closed = 1 OR (opens_at IS NOT NULL AND closes_at IS NOT NULL AND opens_at < closes_at)),
  UNIQUE (record_id, day_of_week)
);

CREATE TABLE directory_record_versions (
  record_version_id TEXT PRIMARY KEY,
  record_id TEXT NOT NULL REFERENCES directory_records(record_id),
  version_number INTEGER NOT NULL,
  snapshot TEXT NOT NULL,
  change_reason TEXT,
  changed_by_user_id TEXT REFERENCES iam_user_accounts(user_id),
  created_at TEXT NOT NULL,
  UNIQUE (record_id, version_number)
);

CREATE TABLE directory_organization_editors (
  organization_editor_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES directory_organizations(organization_id),
  user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  assigned_by_user_id TEXT REFERENCES iam_user_accounts(user_id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','revoked')),
  assigned_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE UNIQUE INDEX uq_editor_active ON directory_organization_editors (organization_id, user_id) WHERE status = 'active';

CREATE TABLE directory_claims (
  claim_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES directory_organizations(organization_id),
  record_id TEXT REFERENCES directory_records(record_id),
  submitted_by_user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted','under_review','more_information_required','approved','rejected','withdrawn')),
  evidence_note TEXT NOT NULL,
  reviewed_by_user_id TEXT REFERENCES iam_user_accounts(user_id),
  reviewed_at TEXT,
  review_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE directory_record_update_submissions (
  update_submission_id TEXT PRIMARY KEY,
  record_id TEXT NOT NULL REFERENCES directory_records(record_id),
  submitted_by_user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  base_version_number INTEGER NOT NULL,
  proposed_changes TEXT NOT NULL,
  risk_class TEXT NOT NULL CHECK (risk_class IN ('low','high')),
  status TEXT NOT NULL CHECK (status IN ('submitted','auto_accepted','pending_verification','approved','rejected','withdrawn')),
  reviewed_by_user_id TEXT REFERENCES iam_user_accounts(user_id),
  reviewed_at TEXT,
  review_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE directory_citizen_reports (
  report_id TEXT PRIMARY KEY,
  record_id TEXT NOT NULL REFERENCES directory_records(record_id),
  reported_by_user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  report_type TEXT NOT NULL CHECK (report_type IN ('incorrect','outdated','closed','other')),
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted','triaged','confirmed','not_confirmed','closed')),
  assigned_verifier_user_id TEXT REFERENCES iam_user_accounts(user_id),
  resolution_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT
);

CREATE TABLE directory_verification_events (
  verification_event_id TEXT PRIMARY KEY,
  record_id TEXT NOT NULL REFERENCES directory_records(record_id),
  verifier_user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  outcome TEXT NOT NULL CHECK (outcome IN ('verified','rejected','needs_follow_up')),
  verified_fields TEXT,
  evidence_summary TEXT NOT NULL,
  source_type TEXT,
  verified_at TEXT NOT NULL,
  next_staleness_deadline TEXT
);
CREATE INDEX ix_verification_record ON directory_verification_events (record_id, verified_at);
