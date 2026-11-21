# HARMEE: Super App Core

To run this in Cursor, see `CURSOR_SETUP.md`.

Backend for the Super App, Phase 1, version 0.3.0. Contains all five modules:

| Module | Purpose | Status |
|---|---|---|
| M1 Identity and Location Defaults | Accounts, structured address, default city, consent, data requests | Complete (no sign-in yet) |
| M2 Information and Directory | Verified organization records, claims, updates, reports, verification | Complete |
| M3 Map and Discovery | Search, nearby results, map features, directions links | Complete |
| M4 Offline Library | Offline packages, favorites, notes, sync | Complete |
| M5 Mini-App Platform | Mini-app submission, review, grants, catalog, server-enforced bridge | Complete |

Phase 1 excludes payments and transactions. No endpoint or request field accepts them, and a guard rejects such fields.

Interface: a web app (`src/web/`, served at `/`) and a native Android app (`android/`, not yet compiled). Both support English, Amharic, Afaan Oromoo, Tigrigna, and Somali. See `docs/final-app-status.md` for what remains before pilot.

## Requirements

- Node.js 22.13 or later. Uses only built-in modules (`node:sqlite`, `node:test`, `node:http`). No npm dependencies.

## Run

```bash
npm test                          # 122 tests
PORT=8080 npm start               # serves /v1 (data in data/super-app.db)
curl localhost:8080/v1/health
```

Environment variables:
- `PORT` (default 8080)
- `DB_PATH` (default `data/super-app.db`)
- `REF_DATA` (default `src/ref/reference.ethiopia.json`: 14 Ethiopian regions and city administrations, major cities, Addis Ababa sub-cities; tests use `src/ref/reference.sample.json`)
- `MAP_OFFLINE_LICENSED` (default off; set to `true` only after licensing is confirmed)
- `SMS_PROVIDER` (`none` default | `outbox` development | `http`), with `SMS_HTTP_URL` and optional `SMS_API_KEY`
- `AUTH_DEV_CODES` (development only; never set in production)

## Operator commands

```bash
node src/cli/grant-role.js <email> <verifier|admin|reviewer>
```

Roles cannot be granted over HTTP. Use this command.

## API (`/v1`)

Responses are `{ "data": ... }` on success and `{ "error": { code, message, details?, requestId } }` on failure. Every response carries `X-Request-Id`. Authentication is a bearer token: `session` means required, `optional` means used if presented, `public` means no token.

| Method | Path | Auth |
|---|---|---|
| POST | `/auth/signup` | public |
| POST | `/auth/code` | public |
| POST | `/auth/session` | public |
| POST | `/me/sign-out` | session |
| PUT | `/me/preferences` | session |
| GET | `/reference` | public |
| GET | `/me` | session |
| PUT | `/me/address` | session |
| PUT | `/me/default-city` | session |
| GET / PUT | `/me/consents` | session |
| POST | `/me/export` | session |
| DELETE | `/me` | session |
| POST | `/admin/organizations` | session (admin) |
| POST | `/admin/organizations/{organizationId}/records` | session (admin) |
| POST | `/org/applications` | session (organization self-registration; stays pending) |
| GET | `/me/org-applications` | session |
| GET | `/admin/organization-applications?status=pending\|approved\|rejected\|all` | session (admin) |
| POST | `/admin/organization-applications/{applicationId}` | session (admin; approve creates the organization and makes the applicant its editor) |
| POST | `/org/applications` | session (organization self-registration; stays pending) |
| GET | `/me/org-applications` | session |
| GET | `/admin/organization-applications?status=pending\|approved\|rejected\|all` | session (admin) |
| POST | `/admin/organization-applications/{applicationId}` | session (admin; approve creates the organization and makes the applicant its editor) |
| GET | `/directory/search` | optional |
| GET | `/directory/records/{recordId}` | optional |
| GET | `/directory/records/{recordId}/directions` | public |
| POST | `/directory/records/{recordId}/updates` | session (editor) |
| POST | `/directory/records/{recordId}/reports` | session |
| POST | `/directory/claims` | session |
| GET | `/discover` | optional |
| GET | `/map/features` | public |
| GET | `/verify/queue` | session (verifier) |
| POST | `/verify/records/{recordId}` | session (verifier) |
| POST | `/verify/updates/{updateId}` | session (verifier) |
| POST | `/verify/reports/{reportId}` | session (verifier) |
| POST | `/verify/claims/{claimId}` | session (verifier) |
| POST | `/offline/estimate` | session |
| POST / GET | `/offline/packages` | session |
| GET / DELETE | `/offline/packages/{packageId}` | session |
| GET | `/me/favorites` | session |
| PUT / DELETE | `/me/favorites/{recordId}` | session |
| GET / POST | `/me/notes` | session |
| PUT | `/me/notes/{noteId}` | session |
| POST | `/sync` | session |
| POST | `/operator/mini-apps` | session (editor) |
| POST | `/operator/mini-apps/{miniAppId}/versions` | session (editor) |
| GET | `/operator/mini-apps/{miniAppId}` | session (editor) |
| GET | `/review/queue` | session (reviewer) |
| POST | `/review/mini-apps/{miniAppId}/versions/{versionId}` | session (reviewer) |
| POST | `/review/mini-apps/{miniAppId}/suspend` | session (reviewer) |
| POST | `/review/mini-apps/{miniAppId}/remove` | session (reviewer) |
| GET | `/mini-apps` | optional |
| GET | `/me/mini-app-grants` | session |
| PUT | `/me/mini-app-grants/{miniAppId}` | session |
| POST | `/mini-apps/{miniAppId}/bridge/{method}` | session |
| GET | `/health` | public |

Bridge methods: `profile.getName`, `city.getDefault`, `directory.getLinkedRecord`, `notifications.send`, `location.current`.

## Layout

```
src/
  app.js                 router, body limit, error envelope, payment guard, response headers
  server.js              process entry point
  kernel/                errors, audit, sessions, RBAC, payment guard, change log, time
  db/                    connection, transactions, migrations 001 to 007
  ref/                   reference-data loader; SAMPLE data and placeholder emergency file
  m1/                    identity: accounts, addresses, default city, consent, data requests
  m2/                    directory: policy, read model, writes, admin, verification
  m3/                    discovery: distance, nearby, map features, directions
  m4/                    offline: packages, favorites, notes; sync protocol
  m5/                    mini-apps: submission, review, grants, catalog, bridge
  cli/grant-role.js      operator tool
test/                    84 tests (HTTP-level, in-memory database)
docs/                    stage reports, decision register, final app status
```

## Known limitations

- SQLite only. PostgreSQL and PostGIS are required before pilot.
- No SMS provider is connected yet; codes are not delivered in production until one is configured.
- Language translations are drafts pending native review.
- Sign-up does not verify email or phone.
- No MFA for privileged roles, no rate limiting, no session refresh.
- No map tiles; map provider pending. Offline map packages are blocked until licensing is confirmed.
- No notification delivery channel.
- No evidence files, object storage, physical deletion, or data export generation.
- Search is `LIKE`-based with no relevance ranking.
- Emergency package is empty until contacts are verified.
- Size estimates and staleness windows are provisional placeholders.
- Reference data is sample only; the pilot city is not yet chosen.
