# Decision Register

Status as of this release. All recommended defaults were approved by the product owner.

| ID | Decision | Approved position | Status |
|---|---|---|---|
| A1 | Pilot city | Sample reference data only; real city to be supplied | Approved as default; **action: supply pilot city and approved reference source** |
| A2 | Hosting region and data residency | Design for in-country storage; not yet selected | Approved as default; legal review still required |
| A3 | Cloud/hosting provider | Not selected | Approved as default; deferred to pilot preparation |
| A4 | Map provider | Not selected; coverage test first | Approved as default |
| A5 | Minimum Android version | Not set in code (no mobile client yet) | Approved as default; set at mobile stage |
| A6 | Backend stack | Node.js 22 with built-in modules, no framework | Approved |
| A7 | Authentication | Opaque bearer session tokens, SHA-256 hashed at rest, 30-day expiry | Approved as interim; replace before pilot |
| A8 | Launch languages | Amharic (`am`) and English (`en`) | Approved |
| A9 | Search engine | PostgreSQL full-text (SQLite LIKE in Stage 2) | Approved; revisit after load test |
| A10 | Offline key management | Not in scope until M4 | Open for M4 |
| A11 | Notification channels | Not in scope until notifications are built | Open |
| A12 | Retention periods | Physical deletion deferred until legal review | Open; blocks physical deletion |
| A13 | Mini-app WebView restrictions | Not in scope until M5 | Open for M5 |
| A14 | Mini-app removal deadline | 30 days, subject to legal review | Approved as default |
| A15 | RTO/RPO | Not set | Open |
| A16 | Pilot load profile | Not set | Open |
| A17 | Navigation accuracy threshold | Set after the 50-location field test | Open |
| A18 | Session policy | 30-day expiry, revoked on deletion request | Approved as default; refresh and MFA deferred |

## Decisions taken in Stage 2 (M2)

| ID | Decision | Rationale |
|---|---|---|
| D-M2-1 | Risk classes: low = publicPhone, publicEmail, websiteUrl; high = recordName, streetAddress, landmark, location, openingHours, services | SRS FR-M2-017/018 requires opening hours, services, and required documents to be high risk; the others are conservative choices to confirm |
| D-M2-2 | Any high-risk field holds the whole submission | Prevents low-risk fields from being published ahead of the high-risk fields they were submitted with |
| D-M2-3 | Day numbering 1 = Monday to 7 = Sunday (ISO 8601) | DDD 7.6 left the convention open |
| D-M2-4 | Overnight hours are not supported | DDD 7.6 requires an explicit representation rule first; rejected with a clear error until decided |
| D-M2-5 | Category staleness windows are the source placeholders (90, 90, 90, 180, 180, 365 days) | Provisional until pilot research validates them |
| D-M2-6 | Editors cannot set location quality above `approximate`; a verifier may mark it `verified` | Keeps unverified coordinates from being presented as verified |
| D-M2-7 | Verifiers cannot review their own submissions or claims | Separation of duties; not in source documents, proposed for approval |
| D-M2-8 | Public search and detail reads do not require sign-in | Directory information is public by design; personalization applies only when a session is presented |

## Open items still requiring a decision

- Pilot city and approved reference data (A1)
- Physical deletion and retention (A12)
- Controlled values for organization types (DDD 7.1 left them TBD; a provisional list is in use)
- Accepted proof of authority for claims (D9 in the documentation set)
- Whether verifiers may verify records they created (currently allowed; proposed to restrict)

## Decisions taken in Stage 3 (M3 to M5)

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-M3-1 | Device location is used per request and never stored | SAD 4.3 and FR-M3-004 | Implemented |
| D-M3-2 | Directions are a `geo:` link handed to the device maps app; no embedded routing | Routing provider not chosen (A4) | Proposed |
| D-M3-3 | Map data is served as GeoJSON; map tiles deferred until the provider is chosen | A4 open | Proposed |
| D-M4-1 | Map packages are blocked unless `MAP_OFFLINE_LICENSED=true` | BR-018 | Implemented |
| D-M4-2 | Size model constants are provisional | Measured values not yet available | Assumed |
| D-M4-3 | Directory edits from devices are refused; local annotations are notes | ADR-005, BR-013 | Implemented |
| D-M4-4 | Default city uses latest-timestamp-wins, with server time breaking ties | FR-M4-022 | Implemented; confirm clock assumptions |
| D-M4-5 | Notes are never merged into directory data | BR-015 | Implemented |
| D-M5-1 | Notifications: 5 per user per app per hour | Proposed rate limit | Proposed |
| D-M5-2 | Service-area matching is at city level; subcity-scoped areas list apps for the whole city | Simplification | Proposed |
| D-M5-3 | Removal keeps mini-app data for 30 days, then due for deletion | A14 | Approved as default |
| D-M5-4 | Reviewer may approve a subset of requested permissions | FR-M5-008 | Implemented |
| D-M5-5 | Suspended mini-apps cannot be reinstated through the API | Not specified in source | Open |
| D-M5-6 | Bridge returns only the granted data; no location is stored by the server | FR-M5-024, SRS 4.5.4 | Implemented |
| D-X-1 | Emergency package is empty until contacts are verified | No numbers asserted in code | Implemented |

## Decisions taken in Stage 4 (sign-in and web app)

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-A-1 | One-time codes: 6 digits, 10-minute life, 5 attempts, stored as hashes, 3 codes per hour | Standard practice; limits guessing | Implemented |
| D-A-2 | Code requests return the same answer whether or not the account exists | Prevents discovering registered contacts | Implemented |
| D-A-3 | Codes are delivered only through the delivery adapter; no provider is configured | A11 open; no provider chosen | Open: pilot blocker |
| D-A-4 | `AUTH_DEV_CODES=true` returns codes in responses for local demos; the server warns at start-up | Lets the app be tried without a provider | Development only; must be off in production |
| D-W-1 | Web app is plain JavaScript with no build step, served by the API server, under a strict CSP | No package installation possible in the build environment; smaller attack surface | Implemented |
| D-W-2 | Map shows points without a base map | Map provider not chosen (A4) | Proposed |
| D-W-3 | Interface in English only for this release | Amharic and Afaan Oromo translations not supplied (A8) | Open |
| D-W-4 | Drafts are visible only to the owning organization's editors, verifiers, and admins | Lets editors and verifiers work before publication; hides drafts from the public | Implemented |
| D-W-5 | Native Android app not built in this release | No Android toolchain available; a web app covers the same flows meanwhile | Open |

## Decisions taken in Stage 5 (languages, SMS, native Android)

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-L-1 | Five interface and message languages: English (en), Amharic (am), Afaan Oromoo (om), Tigrigna (ti), Somali (so) | Stated requirement | Implemented; translations are DRAFTS |
| D-L-2 | Language is optional: a default is used until the user chooses; the choice is saved on the device and on the account | Stated requirement | Implemented |
| D-L-3 | Directory content (organization names, services, hours) is entered by organizations in their own language; no machine translation | Accuracy matters more than automatic translation | Proposed |
| D-S-1 | SMS is provider-neutral. Default provider is none, so nothing is sent until one is configured | No free production SMS provider could be verified from this environment | Open: provider decision needed |
| D-S-2 | HTTP provider adapter posts JSON to a configured URL with an optional Bearer key; it has been tested against a local fake, not a real provider | Lets any provider be connected once chosen | Implemented; needs live testing |
| D-S-3 | Outbox stores message bodies with the code redacted, and recipients masked | Live codes must not be kept in storage or logs | Implemented |
| D-S-4 | Email codes have no provider and are recorded as no_provider | Email delivery not chosen | Open |
| D-N-1 | Native Android app written in Kotlin with Jetpack Compose; source checked but not compiled | No Android SDK in the build environment | Open: build and test needed |
| D-N-2 | Android localization uses platform string resources (values-am, values-om, values-ti, values-so) | Standard platform practice | Implemented |
| D-N-3 | iOS app not built | Not in scope of this release | Open |

## Decisions taken in Stage 6 (native citizen app)

| ID | Decision | Rationale | Status |
|---|---|---|---|
| D-N-4 | Android app covers citizen flows only; staff work stays in the web app | Staff tasks are desk work; web is faster to build and verify | Proposed |
| D-N-5 | Android offline is download records on the server only; local reading cache not built | Needs a local database and sync engine; scheduled for the next stage | Open |
| D-N-6 | Android map view deferred until the map provider is chosen | Depends on A4 | Open |
| D-N-7 | Strings in Android use the same five-language set and keys as the web app | One language set across platforms | Implemented |
