# Web App

A single-page client in `src/web/` (plain HTML, CSS, and JavaScript; no build step). It is served by the same server as the API at `/`.

## Screens

| Route | Who | What |
|---|---|---|
| `#/signin` | everyone | Sign in with a one-time code sent to email or phone |
| `#/signup` | everyone | Create an account with a structured address |
| `#/discover` | everyone | Search a city; optional location for distance; map; list |
| `#/record/{id}` | everyone | Details, provenance, hours, services, directions, save, report, claim |
| `#/record/{id}` (editor) | organization editors | Update the listing (low-risk applies now; high-risk waits for verification) |
| `#/record/{id}` (verifier) | verifiers | Verification form; drafts are visible |
| `#/account` | signed in | Profile, default city, address, consent, data export, account deletion |
| `#/offline` | signed in | Storage use, download a package, package checksums, saved places |
| `#/apps` | everyone | Mini-app catalog, permission grants, test calls to the bridge |
| `#/editor` | editors | Organizations and their places |
| `#/operator` | signed in | Submit a mini-app; see your mini-apps; new versions |
| `#/verify` | verifiers | Queue: listings, changes, reports, access requests |
| `#/review` | reviewers | Queue: mini-app versions; suspend or remove live apps |
| `#/review/app/{id}/version/{id}` | reviewers | Review a version: permissions, retention, decision |
| `#/admin` | admins | Organizations, places, roles (roles are granted with the CLI) |

## Security of the client

- Every value shown from the server or typed by a user is escaped before it is placed in HTML.
- The page uses a strict Content Security Policy: scripts and styles only from the same origin, no inline scripts, no inline style attributes, no framing.
- The API token is kept in local storage on the device. Signing out revokes that session on the server.
- Location is requested only when the user presses "Use my location" and is not stored.

## Accessibility and devices

- Single column on narrow screens; the header scrolls with the page on small screens.
- Labels on all form fields; status messages use a live region.
- Respects device safe-area insets.
- Not yet tested with screen readers or on physical devices.

## Known limitations

- Map shows points only; no base map, because map tiles depend on the provider decision (A4).
- Amharic and Afaan Oromo text is not translated yet; only English is in the interface (A8).
- Not installable and not offline-capable as a web app yet (no service worker).
- Development sign-in shows the code on screen. This must be disabled in production (see below).

## Testing

`test/web-smoke.test.js` loads the real `app.js` in a minimal DOM stub, signs in as each kind of user, and renders every screen against the live server. It catches runtime errors and checks escaping and CSP compliance. It does not check layout, visual design, or behaviour in a real browser. A real-browser test is still required before pilot.

## Running locally

```bash
AUTH_DEV_CODES=true PORT=8080 DB_PATH=data/demo.db node src/server.js
BASE=http://localhost:8080 DB_PATH=data/demo.db node scripts/demo-seed.mjs
# then open http://localhost:8080 and sign in with a demo account email
```

`AUTH_DEV_CODES=true` returns sign-in codes in responses. It is for local demos only.
