# Changelog

## 0.6.0 — Native Android citizen app (complete flows)

- Android app: sign-in, discover, place detail (directions, save, notes, reports), saved places and downloads, mini-apps and permissions, account and privacy (default city, consents, data copy, account deletion), language.
- All 65 interface strings in five languages (drafts pending native review).
- Not compiled in this environment. Not yet: map view, local offline reading, staff screens, iOS.

## 0.5.0 — Five languages, SMS delivery, native Android

- Five languages (English, Amharic, Afaan Oromoo, Tigrigna, Somali) across the API (sign-in messages), the web app (navigation, sign-in, sign-up, discover, account, offline, translated errors), and the native Android app (platform string resources).
- Language preference: `PUT /v1/me/preferences`; saved on the account and, in the web app, on the device.
- Provider-neutral code delivery: `SMS_PROVIDER` (none | outbox | http), `SMS_HTTP_URL`, `SMS_API_KEY`. Outbox records each attempt with the code redacted and recipients masked.
- Migration 009: message outbox.
- Native Android app (Kotlin, Jetpack Compose): sign-in, discover, language. Source written and checked; not compiled.
- Tests: 122 total (11 new for languages and SMS; web language tests added).
- Draft translations: must be reviewed by native speakers before pilot.

## 0.4.0 — Sign-in, web app, and support endpoints

- Sign-in with one-time codes (email or phone): hashed codes, expiry, attempt limit, request limit, uniform responses, delivery adapter. Development mode returns codes for local demos.
- Sign-out revokes only the presented session.
- Web app (`src/web/`): every screen for citizens, editors, verifiers, reviewers, and admins; escaped output; strict Content Security Policy; served by the API server.
- Read endpoints for the screens: `GET /v1/reference`, `GET /v1/me/organizations`, `GET /v1/admin/organizations`, `GET /v1/operator/mini-apps`, `GET /v1/verify/updates/{id}`, `GET /v1/review/mini-apps/{id}/versions/{id}`.
- Drafts visible to the owning editors, verifiers, and admins; still hidden from the public.
- Verifier queue now includes record names, change details, and access-request text.
- Roles are included in the profile response.
- Demo seed script (`scripts/demo-seed.mjs`).
- Tests: 111 total (27 new), including a browser-client smoke test against the live server.
- Migration 008: sign-in codes.

## 0.3.0 — Stage 3: M3 Map and Discovery, M4 Offline Library, M5 Mini-App Platform

- M3: discovery with distance and radius (location not stored); GeoJSON map features with approximate-location notices; directions links for verified, located records.
- M4: offline packages (directory subset, favorites, emergency; map blocked by licensing), storage cap, integrity checksums, favorites, private notes, and the sync protocol with idempotent changes, server-authoritative directory data, and latest-wins default city.
- M5: mini-app submission and versioning, automated checks, reviewer decisions with permission subsets, service-area catalog, user grants, suspension and removal, and the server-enforced bridge with audit.
- Migrations 005 (reviewer role, change log), 006 (offline), 007 (mini-app and permission catalog).
- Fixed during testing: missing `slug` column; reject decision stored with an unaccepted value; manifest validator read the retention statement from the wrong place.
- Tests: 84 total (62 new).
- Known gap found in review: no sign-in endpoint for returning users. Recorded as the top pilot blocker.

## 0.2.0 — Stage 2: M2 Information and Directory

- Migration 004: organizations, directory records (publication constraint), services, opening hours, version snapshots, editor assignments, claims, update submissions, citizen reports, verification events, roles, and categories.
- Public search and detail with city filtering: `filteredCity` and `filterSource` in every response; default city for signed-in users; explicit city overrides.
- Staleness computed on read; stale records remain visible with a warning.
- Editor updates: low-risk applied immediately; high-risk held for verifier approval; all changes versioned.
- Citizen reports and claims; verifier queue; verification, update, report, and claim decisions with separation of duties.
- Router: path parameters, optional authentication for public endpoints, 405 responses.
- Operator CLI for role grants.
- Tests: 42 total (20 new for M2).

Traceability (SRS 4.2): FR-M2-001 to FR-M2-029 are implemented except FR-M2-011 (alternate names), FR-M2-020 and FR-M2-024 (notifications), and the evidence-file parts of FR-M2-013 and FR-M2-025. See `docs/stage-2-report.md`.

## 0.1.0 — Stage 1: platform foundation and M1

- Platform kernel: error model, audit events, opaque session tokens (hashed), router, body limit, request IDs, payment-field guard.
- Migrations 001 (platform), 002 (reference data), 003 (identity, addresses, default-city history, consent, data-subject requests).
- Reference-data loader with sample regions, cities, subcities, and kebeles.
- M1: signup with structured address, profile read, address replacement with history, default-city change with history, consent records, export and deletion requests.
- Tests: 22 tests covering M1 behavior, the payment guard, and the route inventory.

Traceability to SRS M1 requirements:

| Requirement | Implemented by |
|---|---|
| FR-M1-001 account creation | `POST /v1/auth/signup` |
| FR-M1-002 authenticated profile | `GET /v1/me` |
| FR-M1-003 stable identifier | `user_id` (UUID) |
| FR-M1-005 server-side authorization | `resolveSession`; tests for cross-user access |
| FR-M1-006 structured sign-up address | `resolveAddress`, hierarchy tests |
| FR-M1-007 default city from sign-up | `signup` writes preference and `signup` event |
| FR-M1-008/009 change default city | `PUT /v1/me/default-city` |
| FR-M1-011/012 registration and current areas separate | Separate `address_type` rows; test asserts registration unchanged |
| FR-M1-017 consent records | `personal_consent_records`, `PUT /v1/me/consents` |
| FR-M1-019 export request | `POST /v1/me/export` |
| FR-M1-020 deletion request | `DELETE /v1/me` |
| FR-M1-021 revocation stops processing | `hasConsent` returns false after revocation |
| BR-016 no payments | Payment guard, route inventory test |
| FR-M1-010 city shown on filtered results | Not applicable until M3 |
| FR-M1-013/014 registration-area prompt | Not implemented; belongs with M3 search |
| FR-M1-018 review consents | Partly: `GET /v1/me/consents`; UI not in scope |
