# Run Super App in Cursor

## 1. Requirements
- Node.js 22.13 or newer (check with `node --version`). Install from nodejs.org.
- Cursor (cursor.com). Open this folder: File > Open Folder > `super-app-core`.
- Optional, for the Android app: Android Studio (open the `android/` folder).

## 2. Run the tests
Open the Cursor terminal (Ctrl+` or Cmd+`) and run:
```
npm test
```
Expected: `# tests 122`, `# pass 122`, `# fail 0`. No npm install is needed; the project has no dependencies.

## 3. Start the server with the web app
Windows (PowerShell):
```
$env:AUTH_DEV_CODES="true"; $env:PORT="8080"; node src/server.js
```
macOS / Linux:
```
AUTH_DEV_CODES=true PORT=8080 node src/server.js
```
Open http://localhost:8080 in your browser.

`AUTH_DEV_CODES=true` shows sign-in codes on screen instead of sending SMS. Use it only on your own computer.

## 4. Load demo data (in a second terminal)
Windows (PowerShell):
```
$env:BASE="http://localhost:8080"; $env:DB_PATH="data/super-app.db"; node scripts/demo-seed.mjs
```
macOS / Linux:
```
BASE=http://localhost:8080 DB_PATH=data/super-app.db node scripts/demo-seed.mjs
```
The script prints demo account emails. Sign in with one of them, then enter the code shown on screen.

## 5. Try the roles
- Citizen account: Discover, saved places, offline downloads, mini-app permissions.
- Verifier, reviewer, admin accounts: to grant a role, run:
  ```
  node src/cli/grant-role.js <email> verifier
  ```
  (roles are `verifier`, `reviewer`, or `admin`). The seed script already grants roles to its demo accounts.

## 6. Android app (optional)
Open the `android/` folder in Android Studio, let Gradle sync, then run on an emulator. The emulator reaches your computer's server at http://10.0.2.2:8080, so keep step 3 running. See `android/README.md`.

## Limits in this version
- No SMS provider is connected. Codes appear on screen only in development mode.
- Amharic, Afaan Oromoo, Tigrigna, and Somali translations are drafts; native speakers must review them.
- The Android app has not been compiled yet; build it in Android Studio and fix any errors.
- Use only sample reference data until a pilot city is chosen.
- Do not run with `AUTH_DEV_CODES=true` anywhere other than your own computer.

## Project layout
- `src/` server, API modules (m1 identity, m2 directory, m3 discovery, m4 offline, m5 mini-apps), web app in `src/web/`
- `test/` automated tests
- `android/` native Android app (Kotlin)
- `docs/` decisions, stage reports, web app notes
- `scripts/demo-seed.mjs` demo data
