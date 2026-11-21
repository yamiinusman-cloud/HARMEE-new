-- Organization self-registration. An organization signs up through an application; it only
-- becomes a directory organization (with the applicant as its first editor) after an admin approves it.

CREATE TABLE directory_organization_applications (
  application_id TEXT PRIMARY KEY,
  applicant_user_id TEXT NOT NULL REFERENCES iam_user_accounts(user_id),
  display_name TEXT NOT NULL,
  legal_name TEXT,
  organization_type TEXT NOT NULL,
  description TEXT,
  public_phone TEXT,
  public_email TEXT,
  website_url TEXT,
  city_id TEXT REFERENCES ref_cities(city_id),
  applicant_role TEXT NOT NULL,
  evidence_note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  organization_id TEXT REFERENCES directory_organizations(organization_id),
  reviewed_by_user_id TEXT REFERENCES iam_user_accounts(user_id),
  reviewed_at TEXT,
  review_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (status <> 'approved' OR organization_id IS NOT NULL)
);
CREATE INDEX ix_org_applications_status ON directory_organization_applications (status, created_at);
CREATE INDEX ix_org_applications_applicant ON directory_organization_applications (applicant_user_id);
