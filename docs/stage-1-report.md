# Stage 1 Report: Platform Foundation and M1

Scope: SAD section 21, steps 2 and 3. Repository: `super-app-core`.

## 1. What was built

- Platform kernel: error envelope, request IDs, body size limit (64 KB), JSON validation, opaque session tokens (SHA-256 hashed at rest), audit events, synchronous transaction helper, payment-field guard.
- Database: forward-only migrations recorded in `platform_schema_migrations`; reference data loader; identity schema matching DDD 6.1–6.7.
- M1 services and routes: sign-up, profile read, address update, default-city change, consent, export and deletion requests.

## 2. What was tested

- 22 automated tests (`npm test`), all passing.
- Coverage by area:
  - Sign-up: success, missing contact, invalid hierarchy, subcity and kebele rules, duplicate email (409).
  - Authorization: missing and invalid tokens (401), cross-user isolation.
  - Default city: initial value from sign-up, change with history event, no-op when unchanged, unknown city rejected.
  - Address: replacement retires the old row (history kept, one active row), default city unaffected, invalid type rejected.
  - Consent: append-only, latest decision per purpose, unknown purpose and decision rejected.
  - Audit: profile read writes `personal.read`.
  - Data rights: export returns 202; deletion marks the account and revokes the session.
  - Payments: rejected in sign-up and address update with no partial record; payment guard unit tests; no endpoint path mentions payments or transactions.
  - Transport: 404 for unknown route, 400 for malformed JSON.
- Smoke test: server started with `node src/server.js`; health, sign-up, profile, default-city change, and payment rejection exercised with curl.

## 3. What is incomplete

- PostgreSQL/PostGIS migration (DDD target). Current database is SQLite.
- Physical deletion, data export generation, and the legal retention policy (A12).
- Refresh tokens, MFA, rate limiting, and the approved authentication method (A7).
- Registration-area prompt (FR-M1-013/014), which depends on M3 search.
- Consent purposes and policy text pending legal review.

## 4. Security findings

- None blocking. Self-review findings:
  - The payment guard is a deny-list. It catches keys, not values. This is acceptable for Phase 1 and must be paired with contract review.
  - Deleted-account emails remain reserved by the unique index until physical deletion. This is intentional for now and needs a documented rule.
  - Sessions have no rate limiting. Required before pilot.

## 5. Decision changes

| Decision | Change | Reason |
|---|---|---|
| A6 stack | Node.js built-ins, no framework | Offline build environment with no package installation; must be ratified |
| ADR-002 database | SQLite for Stage 1 | Same reason; schema kept PostgreSQL-compatible |
| A7 authentication | Interim opaque tokens | Placeholder until approved method |

## 6. Data quality

- Reference data is SAMPLE only. Codes for subcity and kebele must be globally unique in the approved source (enforced by convention, documented in `seed.js`).

## 7. Decisions needed before Stage 2

1. Confirm stack (A6) and database for pilot (ADR-002); approve SQLite-to-PostgreSQL plan.
2. Approve authentication method (A7) and session policy (A18).
3. Confirm launch locales (A8) and consent purpose list.
4. Confirm pilot city (A1) and provide approved reference data.
5. Legal confirmation of deletion behavior and retention (A12).

## 8. Next stage

Stage 2: M2 Information and Directory (DDD section 7; SRS 4.2). Begin only after decisions 1–4 are answered, or after the recommended defaults are logged as accepted.
