# Stage 2 Report: M2 Information and Directory

Scope: SRS section 4.2 (FR-M2-001 to FR-M2-029), DDD section 7, SAD section 4.2.
Repository: `super-app-core`, version 0.2.0.

## 1. What was built

- Schema (migration `004_directory.sql`): organizations, directory records with provenance and a publication constraint, services, opening hours, version snapshots, editor assignments, claims, update submissions, citizen reports, verification events, roles, and categories.
- Public read: search by city, subcity, category, and text (with an explicit or default city and `filteredCity` and `filterSource` in every response); record detail with provenance and staleness.
- Administration: create organizations and draft records (admin role).
- Editor workflow: low-risk updates apply at once; high-risk updates wait for a verifier. Editors are limited to their own organization.
- Citizen reports: enter a queue; never change the record.
- Claims: submitted by citizens; approval grants editor access to the organization.
- Verification: publish, reject, or request follow-up for a record; approve or reject updates; resolve reports and claims; queue view.
- Staleness: computed on read, so stale records are flagged without a background job. Re-verification restores them.
- Route support: path parameters (`/:recordId`), 405 for wrong methods, and optional sign-in for public endpoints.
- Operator CLI: `src/cli/grant-role.js` grants the verifier or admin role.

## 2. What was tested

42 tests in total (`npm test`), all passing. M2 tests (20) cover:

- Publication: drafts are hidden; the database refuses to publish an unverified record; verification publishes and records provenance.
- City filtering: anonymous users must name a city; signed-in users default to their own city; an explicit city overrides the default; results are scoped by city.
- Filters: text, category, and subcity; SQL wildcards are treated as literal text.
- Staleness: stale records stay visible with a warning and appear in the verifier queue; re-verification restores them.
- Location: records without coordinates are listed but not map-pinnable.
- Roles: only verifiers can read the queue or verify; only admins can create organizations.
- Editors: low-risk updates apply immediately with a new version; high-risk updates are invisible until approved; a high-risk field holds the whole update; cross-organization edits and unknown fields are rejected; stale base versions are refused; opening-hours rules are enforced.
- Separation of duties: a verifier cannot approve their own high-risk update.
- Claims: a duplicate open claim is refused.
- Citizen reports: the record is unchanged before and after confirmation.
- Audit: verifier actions are attributed to the verifier.
- Payments: fields are rejected on M2 endpoints as well.

Smoke test: the server started on a fresh database; search, the verifier queue, the CLI role grant, and the 405 response were checked with curl.

## 3. What is incomplete

- PostgreSQL/PostGIS migration (still SQLite). Coordinates are stored as plain latitude and longitude, with no spatial index.
- Evidence files (`record_evidence`, `claim_evidence`) and object storage: not implemented; only text evidence notes are stored.
- Translations and additional category assignments (DDD 7.3, 7.4): not implemented.
- Overnight opening hours (D-M2-4): rejected until the representation rule is decided.
- Notifications to editors and reporters (FR-M2-020, FR-M2-024): no channel yet (A11).
- Staleness re-verification task is exposed in the queue, not as a scheduled job.
- Organization-level editing (only record-level fields are editable).
- Search relevance and ranking: alphabetical only (BR-007 forbids paid ranking; relevance is not yet designed).
- Pagination is offset-based; a count of total matches is not returned.

## 4. Security and privacy review

- Public endpoints return no personal data. Verifier identities are stored for accountability but are not exposed in public responses (only the verification source is shown).
- Snapshots exclude personal data and time-dependent fields.
- Editors cannot change status, verification fields, or version numbers; unknown fields are rejected (tested).
- Concern: the verification queue returns record IDs and names to any verifier. Acceptable for the pilot; restrict by city when verifier scopes are introduced.
- Concern: offset pagination and no rate limiting on public search. Required before pilot (see Stage 1 report).

## 5. Decision changes

See `docs/decisions.md` (D-M2-1 to D-M2-8). Decisions D-M2-1, D-M2-2, D-M2-6, D-M2-7 need explicit confirmation; the others are proposed defaults.

## 6. Data quality

- Staleness windows are the provisional placeholders from the source baseline (D-M2-5).
- Sample categories only. The approved category list and organization types are still needed.
- Coordinates are optional. Records without them are shown in lists and are not drawn on the map.

## 7. Decisions needed before Stage 3

1. Confirm the risk classes (D-M2-1) and the all-or-nothing hold rule (D-M2-2).
2. Confirm that verifiers cannot review their own work (D-M2-7).
3. Decide the overnight-hours representation (D-M2-4).
4. Approve the controlled lists for organization types and categories.
5. Provide the approved staleness windows (D-M2-5) and the pilot city's reference data (A1).

## 8. Next stage

Stage 3: M3 Map and Discovery (SRS 4.3; SAD 4.3). M3 builds on M2 search and adds the map layer, nearby results with device location (when permitted), and the directions handoff. M3 also needs the registration-area prompt (FR-M1-013/014) and the `filteredCity` display on every results screen.
