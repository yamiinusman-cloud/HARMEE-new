# Super App Citizen: Android (native)

Native Android app in Kotlin with Jetpack Compose. It is the phone app for citizens. Staff work (verifying listings, reviewing mini-apps, administration) is done in the web app.

**Status: source complete for the citizen flows; NOT compiled or run.** This build environment has no Android SDK or Gradle. Build in Android Studio and fix anything it reports before relying on it.

## What it does

- **Sign in** with a one-time code by email or phone (development codes are shown on screen when the server runs in development mode).
- **Discover** places in a city, with search and city chips.
- **Place detail**: address, verification date, stale warning, opening hours, services, directions (opens the device's maps app with the `geo:` link), save or unsave, private notes, and problem reports.
- **Saved places and downloads**: saved places list, download the places in your default city, see storage use, delete downloads.
- **Mini-apps**: catalogue for your default city, permission checkboxes, and a test call for each granted permission.
- **Account and privacy**: default city, privacy choices (turn each purpose on or off), request a copy of your data, delete your account.
- **Language**: English, Amharic, Afaan Oromoo, Tigrigna, Somali. The choice is saved on the device and, when signed in, on your account.

## What is not in the Android app yet

- **Map view.** Needs a map provider and API key (decision A4).
- **Offline reading.** Downloads are recorded on the server, but the app does not yet keep a local copy of places to read without a connection. A local database is needed for that.
- **Background sync.** The app calls the server directly; the sync protocol is not used yet.
- **Location-based distance.** Discover shows distance only when the server returns it; the app does not request device location yet.
- **Staff screens** (verifier, reviewer, admin, organization editing and mini-app submission). Use the web app for these.
- **iOS app.** Not built.

## Build

1. Install Android Studio (current stable).
2. Open the `android/` folder.
3. Let Gradle sync and accept SDK licences. If a library version is not found, update the versions in `app/build.gradle.kts`.
4. Start the development server on your computer:
   ```bash
   AUTH_DEV_CODES=true PORT=8080 DB_PATH=data/demo.db node src/server.js
   ```
5. Run the app on an emulator. It reaches the server at `http://10.0.2.2:8080`.
6. Sign in with a demo account from `scripts/demo-seed.mjs`, and use the code shown on screen.

## Before any release

- **HTTPS only.** Change `API_BASE_URL` in `app/build.gradle.kts` to your production address. Do not allow plain HTTP.
- **Turn off development codes.** `AUTH_DEV_CODES` must be unset on the server, and an SMS provider must be connected.
- **Change the application ID** from `example.superapp.citizen`.
- **Review every translation.** The Amharic, Afaan Oromoo, Tigrigna, and Somali strings are drafts. Have native speakers check them, and check the Ethiopic script on real devices.
- **Test on real devices**, including low-end Android (2 GB RAM is the target), with TalkBack, and on poor networks.
- **Add an app icon** and store listing.

## Files

```
app/src/main/java/example/superapp/citizen/
  CitizenApp.kt       start-up; loads the saved session
  MainActivity.kt     navigation, sign-in, discover, language
  CitizenScreens.kt   place detail, saved places and downloads, mini-apps, account and privacy
  Api.kt              all calls to the API (run on background threads)
  Session.kt          token and language storage on the device
app/src/main/res/values*/strings.xml   interface text for the five languages (65 strings each)
```
