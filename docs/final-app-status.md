# Super App: Final Build Status

Version: 0.6.0 (backend complete; web app built in five languages; Android source written; not yet pilot-ready)

## What "final app" means in this release

This release contains the complete Phase 1 **backend** for all five modules (M1 to M5), with 84 automated tests passing.

It does not yet contain the user-facing applications. The mobile app, the responsive web app, and the organization, verifier, and reviewer portals are client projects that consume the API documented in `docs/` and the route list in `README.md`. They were not built in this environment, which has no Android SDK, no browser build toolchain, and no network access for package installation.

## Module status

| Module | Backend | Tests | Client UI | Notes |
|---|---|---|---|---|
| M1 Identity and Location Defaults | Complete, except sign-in | 22 | Not built | No sign-in for returning users; sign-up does not verify contacts |
| M2 Information and Directory | Complete | 20 | Not built | Evidence files not implemented |
| M3 Map and Discovery | Complete (GeoJSON, directions link) | 7 | Not built | No map tiles; provider pending (A4) |
| M4 Offline Library | Complete (packages, sync) | 13 | Not built | Map packages blocked by licensing |
| M5 Mini-App Platform | Complete | 18 | Not built | Notifications accepted but not delivered |
| Shared kernel | Complete | (covered by module tests) | n/a | MFA not implemented; rate limits only on sign-in codes |
| Web app (citizen, editor, verifier, reviewer, admin) | Complete (single page) | 11 smoke | Built | Not tested in a real browser; English only; no offline shell |
| Android app (native, Kotlin) | Citizen flows written, not compiled | 0 | Sign-in, discover, place detail, saved and downloads, mini-apps, account, language | Build and test in Android Studio; no map, no local offline reading, no staff screens; see android/README.md |

## Pilot blockers

These must be closed before real citizens use the app.

0. **SMS provider (critical).** Sign-in works end to end, but no SMS provider is connected. The adapter is ready (`SMS_PROVIDER=http`), but a provider must be chosen and tested live, and development mode (`AUTH_DEV_CODES`) must be off in production. No free production SMS service could be verified from this environment; the options need to be checked against current terms.
0a. **Translations (critical for pilot).** Amharic, Afaan Oromoo, Tigrigna, and Somali text is drafted and must be reviewed by native speakers. The web app covers the main screens; some screens remain in English.
0b. **Android build.** The native app has not been compiled. Build it in Android Studio and test on devices.
1. **Database.** Move from SQLite to PostgreSQL with PostGIS (ADR-002). The schema follows the DDD, but the spatial functions and the migration have not been run against PostgreSQL.
2. **Pilot city and reference data (A1).** The current data is sample only.
3. **Authentication (A7).** Replace the interim tokens with the approved method. Add signup verification of email or phone.
4. **MFA for privileged roles (FR-SH-004).** Verifier, reviewer, and admin accounts currently use password-free sessions with no second factor.
5. **Rate limiting and abuse controls.** Required on search, sync, and the bridge.
6. **Legal review (A12, section 16.3 of the documentation set).** Retention, deletion, consent wording, and data residency.
7. **Licensing (A4, BR-018).** Map provider and offline map rights. Until these are settled, offline maps stay off.
8. **Verified emergency contacts.** The emergency package is empty until the pilot authority supplies them.
9. **Staleness windows and size model.** Both are placeholders.
10. **Native Android app.** Source is written for sign-in, discover, and language. Map, saved places, offline, reports, and mini-apps still need to be added to the Android app.
10a. **Real-browser testing** on current Android Chrome and iOS Safari, with screen-reader checks.
11. **Security test and load test.** Penetration test, and a load test at the agreed pilot profile (A16).
12. **Operations.** Backup and restore drill (FR-SH-009), monitoring and alerts (FR-SH-008), and support procedures.

## Known limitations (not blockers, but should be scheduled)

- Search is `LIKE`-based with no relevance ranking (FR-M3-012 not met).
- Pagination is offset-based, with no total count on the directory endpoint.
- The sync change log is not compacted.
- No OpenAPI contract yet; the route list is generated from code.
- No operator notifications for suspension or removal (FR-M5-013).
- Suspended mini-apps cannot be reinstated through the API.
- Device location is not verified server-side; the bridge checks the grant only.

## How to run

```bash
cd super-app-core
npm test                                   # 122 tests
AUTH_DEV_CODES=true PORT=8080 npm start    # open http://localhost:8080 (development sign-in)
```

Demo data:
```bash
BASE=http://localhost:8080 DB_PATH=data/super-app.db node scripts/demo-seed.mjs
```

Operator commands:
```bash
node src/cli/grant-role.js <email> <verifier|admin|reviewer>
```

## Release sign-off

| Gate | Owner | Status |
|---|---|---|
| Architecture approved | Product and engineering | Approved as baseline (decisions register) |
| Security review | Security reviewer | Not started |
| Legal review | Legal | Not started |
| Pilot city and reference data | Product owner | Open (A1) |
| PostgreSQL migration verified | Engineering | Not started |
| Client apps accepted | Product owner | Not started |
| Load and penetration tests | QA and security | Not started |
