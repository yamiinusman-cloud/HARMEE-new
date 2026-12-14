# HARMEE: Super App Core

Backend and multi-language client interfaces for the **HARMEE Super App** (Phase 1, `v0.3.0`).

> **Cursor Users:** See [CURSOR_SETUP.md](CURSOR_SETUP.md) for editor setup instructions.

---

## Overview & Phase 1 Modules

Phase 1 implements all five core modules:

| Module | Purpose | Status |
| :--- | :--- | :--- |
| **M1: Identity & Location Defaults** | Accounts, structured addresses, default city, consent, data requests | Complete *(no sign-in yet)* |
| **M2: Information & Directory** | Verified organization records, claims, updates, reports, verification | Complete |
| **M3: Map & Discovery** | Search, nearby results, map features, directions links | Complete |
| **M4: Offline Library** | Offline packages, favorites, notes, sync | Complete |
| **M5: Mini-App Platform** | Mini-app submission, review, grants, catalog, server-enforced bridge | Complete |

* **Payment Guard:** Phase 1 strictly excludes payments and transactions. No endpoint or request field accepts payment data, and a kernel-level guard actively rejects payment-related fields.
* **Client Interfaces:** Includes a web app (`src/web/`, served at `/`) and a native Android app (`android/`, not yet compiled). Both support **English**, **Amharic**, **Afaan Oromoo**, **Tigrigna**, and **Somali**.
* **Pilot Readiness:** See [docs/final-app-status.md](docs/final-app-status.md) for remaining pre-pilot items.

---

## Requirements

* **Node.js `22.13` or later**
* **Zero external npm dependencies:** Built exclusively with Node.js built-in modules (`node:sqlite`, `node:test`, `node:http`).

---

## Quick Start

```bash
# Run the test suite (122 tests)
npm test

# Start the server on port 8080 (stores data in data/super-app.db)
PORT=8080 npm start

# Verify the server is running
curl http://localhost:8080/v1/health

Environment Variables
| Variable | Default | Description |
|---|---|---|
| PORT | 8080 | HTTP server listening port |
| DB_PATH | data/super-app.db | SQLite database file path |
| REF_DATA | src/ref/reference.ethiopia.json | Reference data (14 Ethiopian regions/city administrations, major cities, Addis Ababa sub-cities; tests use src/ref/reference.sample.json) |
| MAP_OFFLINE_LICENSED | off | Set to true only after offline map licensing is confirmed |
| SMS_PROVIDER | none | SMS delivery mode (none default | outbox development | http) |
| SMS_HTTP_URL | — | Endpoint URL when SMS_PROVIDER=http |
| SMS_API_KEY | — | Optional API key when SMS_PROVIDER=http |
| AUTH_DEV_CODES | — | Development only — never set in production |
Operator CLI
Roles cannot be granted over HTTP. Grant privileged roles locally using:
node src/cli/grant-role.js <email> <verifier|admin|reviewer>

API Reference (/v1)
 * Response Envelope:
   * Success: { "data": ... }
   * Error: { "error": { "code", "message", "details?", "requestId" } }
   * Every response includes an X-Request-Id header.
 * Authentication (Bearer Token):
   * public — No token required.
   * optional — Used if presented.
   * session — Valid bearer session token required.
Auth & User Profile (M1)
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | /auth/signup | public | Create account |
| POST | /auth/code | public | Request verification code |
| POST | /auth/session | public | Exchange code for bearer session |
| POST | /me/sign-out | session | Invalidate current session |
| GET | /reference | public | Fetch regions, cities, and sub-cities |
| GET | /me | session | Get current user profile |
| DELETE | /me | session | Request account deletion |
| PUT | /me/preferences | session | Update user preferences |
| PUT | /me/address | session | Update structured address |
| PUT | /me/default-city | session | Set default city |
| GET / PUT | /me/consents | session | View or update consent settings |
| POST | /me/export | session | Request user data export |
Organizations, Directory & Verification (M2)
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | /admin/organizations | session (admin) | Create organization |
| POST | /admin/organizations/{organizationId}/records | session (admin) | Add directory record |
| POST | /org/applications | session | Organization self-registration (starts pending) |
| GET | /me/org-applications | session | List user's organization applications |
| GET | /admin/organization-applications | session (admin) | Filter by ?status=pending|approved|rejected|all |
| POST | /admin/organization-applications/{applicationId} | session (admin) | Approve (creates org & sets applicant as editor) or reject |
| GET | /directory/search | optional | Search directory records |
| GET | /directory/records/{recordId} | optional | Get directory record details |
| GET | /directory/records/{recordId}/directions | public | Get directions link for record |
| POST | /directory/records/{recordId}/updates | session (editor) | Submit record update |
| POST | /directory/records/{recordId}/reports | session | Report an issue on a record |
| POST | /directory/claims | session | Submit a claim |
| GET | /verify/queue | session (verifier) | View pending verification items |
| POST | /verify/records/{recordId} | session (verifier) | Verify directory record |
| POST | /verify/updates/{updateId} | session (verifier) | Verify record update |
| POST | /verify/reports/{reportId} | session (verifier) | Verify user report |
| POST | /verify/claims/{claimId} | session (verifier) | Verify claim |
Map & Discovery (M3)
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | /discover | optional | Nearby and discovery results |
| GET | /map/features | public | Map feature overlays |
| GET | /health | public | Service health check |
Offline Library & Sync (M4)
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | /offline/estimate | session | Estimate offline package size |
| POST / GET | /offline/packages | session | Request or list offline packages |
| GET / DELETE | /offline/packages/{packageId} | session | Download or delete offline package |
| GET | /me/favorites | session | List saved favorites |
| PUT / DELETE | /me/favorites/{recordId} | session | Add or remove favorite |
| GET / POST | /me/notes | session | List or create user notes |
| PUT | /me/notes/{noteId} | session | Update user note |
| POST | /sync | session | Sync offline changes |
Mini-App Platform (M5)
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | /operator/mini-apps | session (editor) | Register a new mini-app |
| POST | /operator/mini-apps/{miniAppId}/versions | session (editor) | Submit a mini-app version |
| GET | /operator/mini-apps/{miniAppId} | session (editor) | View operator mini-app details |
| GET | /review/queue | session (reviewer) | List mini-apps pending review |
| POST | /review/mini-apps/{miniAppId}/versions/{versionId} | session (reviewer) | Approve or reject mini-app version |
| POST | /review/mini-apps/{miniAppId}/suspend | session (reviewer) | Suspend a mini-app |
| POST | /review/mini-apps/{miniAppId}/remove | session (reviewer) | Remove a mini-app |
| GET | /mini-apps | optional | Browse published mini-app catalog |
| GET | /me/mini-app-grants | session | List user permission grants |
| PUT | /me/mini-app-grants/{miniAppId} | session | Update permission grants for a mini-app |
| POST | /mini-apps/{miniAppId}/bridge/{method} | session | Invoke server-enforced bridge method |
> Supported Bridge Methods: profile.getName, city.getDefault, directory.getLinkedRecord, notifications.send, location.current.
> 
Project Structure
src/
├── app.js                 # Router, body limit, error envelope, payment guard, response headers
├── server.js              # Process entry point
├── kernel/                # Errors, audit, sessions, RBAC, payment guard, change log, time
├── db/                    # Connection, transactions, migrations 001 to 007
├── ref/                   # Reference-data loader; sample data and placeholder emergency file
├── m1/                    # Identity: accounts, addresses, default city, consent, data requests
├── m2/                    # Directory: policy, read model, writes, admin, verification
├── m3/                    # Discovery: distance, nearby, map features, directions
├── m4/                    # Offline: packages, favorites, notes, sync protocol
├── m5/                    # Mini-apps: submission, review, grants, catalog, bridge
├── web/                   # Multi-language web interface (served at /)
└── cli/grant-role.js      # Operator CLI tool
android/                   # Native Android client (not yet compiled)
test/                      # HTTP-level test suites (in-memory SQLite database)
docs/                      # Stage reports, decision register, final app status

Known Limitations
 * Database: SQLite only. PostgreSQL and PostGIS are required before pilot.
 * SMS & Authentication: No SMS provider is connected yet (codes are not delivered in production until configured), sign-up does not verify email or phone, and there is no MFA for privileged roles, rate limiting, or session refresh.
 * Localization: Language translations are drafts pending native review.
 * Maps & Offline Packages: No map tiles (map provider pending), and offline map packages remain blocked until licensing is confirmed.
 * Notifications & Storage: No notification delivery channel, evidence file uploads, object storage, physical deletion, or data export file generation.
 * Search & Data: Search is LIKE-based with no relevance ranking; emergency packages are empty until contacts are verified; size estimates and staleness windows are provisional placeholders; reference data is sample-only and the pilot city is not yet chosen.

