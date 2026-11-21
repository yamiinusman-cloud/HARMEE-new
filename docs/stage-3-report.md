# Stage 3 Report: M3 Map and Discovery, M4 Offline Library, M5 Mini-App Platform

Scope: SRS sections 4.3, 4.4, 4.5 and 4.6 (selected items); DDD sections 8, 9, 10; SAD sections 4.3 to 4.5 and 9.
Repository: `super-app-core`, version 0.3.0.

## 1. What was built

**M3 Map and Discovery**
- `GET /v1/discover`: search within the filtered city, with optional device location (`lat`, `lng`) and radius. Located records are sorted by distance; records without coordinates are kept last and never given a distance. Location is used for the request and not stored.
- `GET /v1/map/features`: GeoJSON for the city map, limited to a bounding box. Only records with a point appear as features. Approximate locations carry a notice that they may not be the exact entrance (FR-M3-013). Records without a point are counted in `missingLocationCount` (FR-M3-009).
- `GET /v1/directory/records/{id}/directions`: a `geo:` link for verified, located records only. The app hands this to the device's own maps app. No routing engine is embedded.

**M4 Offline Library**
- Package estimate, creation, listing, detail with manifest and checksum, and deletion. Four package types: `directory_subset`, `favorites`, `emergency`, and `map_region`.
- `map_region` is refused (403 `OFFLINE_NOT_LICENSED`) until `MAP_OFFLINE_LICENSED=true` is set. This enforces BR-018 and the licensing rule in FR-M3-011.
- Storage cap enforced against the user's preference (default 1.5 GiB). Packages that would exceed it are refused (409 `STORAGE_CAP_EXCEEDED`).
- Favorites with union semantics and soft removal (FR-M4-019).
- Private notes, stored separately and never merged into directory data (FR-M4-020). Each note records the record version it was written against.
- Sync (`POST /v1/sync`):
  - Each device is registered by an opaque installation ID.
  - Each client change ID is recorded, so a repeat is returned as `duplicate` and not applied again (FR-M4-017).
  - Directory edits from a device are refused with `SERVER_AUTHORITATIVE` and the server copy is returned (FR-M4-018, ADR-005). The local annotation belongs in a note.
  - Default city uses latest-timestamp-wins. A device change older than the server's latest change returns `conflict` with the server value (FR-M4-022).
  - Server changes since the device's token are returned, with the latest state per record. Removed or no-longer-public records are reported as `remove`.
  - Changes are processed one at a time. A bad change is rejected on its own and does not fail the batch.

**M5 Mini-App Platform**
- Submission (`POST /v1/operator/mini-apps`) by an editor of the organization, linked to a verified record (BR-008). Automated checks run before review: permissions must be in the catalog, no duplicates, purposes and the retention statement must have content, and service areas must name real cities and subcities (FR-M5-003).
- Versioning: new versions after rejection or change. An approved app keeps serving its current version while a new one is in review. Approving a version retires the previous one.
- Review: approve (with a chosen subset of permissions), reject, or request changes. Rejections return the reason to the operator (FR-M5-009). Reviewers cannot approve their own submissions.
- Catalog (`GET /v1/mini-apps`): approved, non-suspended apps whose approved service area includes the city. The linked record must still be public (FR-M5-004, FR-M5-006).
- Grants: a user can grant or revoke only permissions the app declared and that were approved. Grant history is kept; the active grant is the one with no revocation (FR-M5-015, FR-M5-016).
- Bridge (`POST /v1/mini-apps/{id}/bridge/{method}`): five methods. Each call runs these checks in order, and any failure is audited and denied:
  1. The app is approved and not suspended or removed (`APP_NOT_ACTIVE`).
  2. The method is known (`UNKNOWN_METHOD`).
  3. The permission is declared and approved in the current version (`PERMISSION_NOT_DECLARED`).
  4. The user has an active grant (`PERMISSION_NOT_GRANTED`).
  5. Method-specific rules: notifications need the user's notifications consent (`CONSENT_REQUIRED`) and are limited to 5 per user per app per hour (`RATE_LIMITED`); linked-record access returns only the app's own record (`NOT_AVAILABLE` if it is not public).
- Suspension takes effect on the next bridge call (FR-M5-011, BR-012) and removes the app from the catalog.
- Removal revokes every grant and sets a deletion date 30 days out (FR-M5-012, A14).
- Bridge audit rows store the method, the permission, the decision, and the reason. They do not store request payloads (DDD 10.8).

Supporting changes:
- Migration 005: adds the `reviewer` role and a sequence-backed change log for sync.
- Migration 006: offline tables (DDD 9).
- Migration 007: mini-app tables (DDD 10) and the Phase 1 permission catalog (five permissions from SRS 4.5.4).
- Router now passes response headers through, so the map endpoint sends an `ETag`.

## 2. What was tested

84 tests in total, all passing (`npm test`). New in this stage: 62.

- **M3 (7 tests):** distance calculation; default-city search without location; distance ordering with unlocated records last; radius filtering; paired and bounded coordinates; no storage of request coordinates; map features (pinnable only, bounding box, approximate notice, ETag); malformed bounding boxes; directions only for verified, located records.
- **M4 (13 tests):** estimate before download; map packages refused without licensing; directory package built, checksummed, listed, and deleted; ownership of packages; emergency package caveat when no contacts are verified; storage cap refusal; favorites; private notes; duplicate sync change applied once; directory conflict resolved to the server copy with notes kept; catch-up sync since a token; latest-timestamp-wins default city; per-change rejection in a batch; payment fields rejected.
- **M5 (18 tests):** submission requires an editor and a verified record; automated checks; payment fields rejected; no self-review; rejection with reason and resubmission; catalog by city and by default city; grant only declared permissions, and revoke; bridge denial without grant (audited); undeclared permission denial; success returning only the granted field; unknown method denial; notifications consent and rate limit; linked-record scope; suspension taking immediate effect; removal revoking grants; role boundaries; version retirement with the app staying live.

Two defects were found during testing and fixed:
- The mini-app table was missing its `slug` column, which caused a server error on submission.
- The rejection path stored the raw decision value, which the reviews table does not accept.

Also fixed: the manifest validator read the retention statement from the wrong place.

## 3. What is incomplete

- PostgreSQL and PostGIS. Everything still runs on SQLite. Spatial queries use a bounding box and distance in application code, with a candidate cap of 500 records.
- Map tiles and the map provider (A4). Map features are GeoJSON only. Offline map packages are blocked until licensing is confirmed.
- Notifications channel (A11). `notifications.send` accepts and audits the message but does not deliver it.
- Multi-factor authentication for verifier, reviewer, and admin accounts (FR-SH-004).
- **Sign-in for returning users.** There is no sign-in endpoint; sessions are issued only at sign-up. This is the most important gap in the release.
- Signup verification of email or phone. Sign-up accepts any well-formed contact without confirming it.
- Session refresh and rate limiting on any endpoint (A18).
- Physical deletion and data export generation (A12).
- Evidence files and object storage (ADR-003).
- Operator notification of suspension and removal (FR-M5-013).
- Reinstatement of suspended mini-apps (not specified in the source).
- Change-log compaction for sync.
- Relevance ranking and alternate spellings (FR-M3-012).
- The bridge does not verify device location. `location.current` only checks the grant; the device supplies the position.
- Emergency contacts: none are verified, so the emergency package is empty by design.

## 4. Security and privacy review

Controls in place and tested:
- Mini-apps reach platform data only through the bridge, and every call is checked on the server (ADR-004). Client checks are not relied on.
- Permission checks happen in a fixed order, and each denial is recorded with a reason.
- Suspension and removal take effect immediately.
- Self-review is blocked for records, updates, claims, reports, and mini-app versions.
- Editors cannot change status, verification, or version fields.
- Offline notes and favorites belong to their owner; other users get 404.
- Bridge audit rows exclude request payloads.

Concerns to address before pilot:
- The bridge's `profile.getName` and `directory.getLinkedRecord` return data to the mini-app once the user grants it. The purpose text is shown to the user, but the granted data itself is not limited to what the purpose needs. Review with the security reviewer.
- The sync change log is global. It exposes the identity of changed records to any signed-in user through the change feed, but only public record data is returned, so this is acceptable for Phase 1. Confirm.
- The notification rate limit counts audit rows, which is adequate for the pilot but would not survive a high-volume deployment.

## 5. Decision changes

See `docs/decisions.md`, section "Decisions taken in Stage 3". Proposed defaults requiring confirmation: the sync conflict rule for default city, the one-subcity-per-service-area granularity, the five-per-hour notification limit, and 30-day removal retention (A14, already approved as a default).

## 6. Data quality

- Size estimates are provisional placeholders (`SIZE_MODEL` in `src/m4/offline.js`) until measured on real content.
- Emergency contacts are left unset on purpose. They must be verified by the pilot authority.
- Catalog and service areas depend on approved reference data (A1).

## 7. Decisions needed before pilot

1. Confirm the bridge data-minimization approach and the purpose text requirements (see section 4).
2. Confirm the notification rate limit and whether notifications are needed for the pilot (A11).
3. Supply and verify emergency contacts; decide whether the emergency package ships empty.
4. Confirm the map provider and offline licensing (A4, BR-018).
5. Decide the reinstatement path for suspended mini-apps.

## 8. Next step

Release readiness, the security and legal review gates, and the remaining platform items are summarized in `docs/final-app-status.md`.
