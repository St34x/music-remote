# Music Remote Helper (spike, 0.1.1)

A small Android app that lets the music-remote glasses plugin, running inside the Even app on the same phone, read and control what the phone is playing. It follows the YouTube Music media session (else the first playing one) and serves a token-protected HTTP API on `127.0.0.1:28901`. The API contract is in [`../docs/protocol.md`](../docs/protocol.md).

- App label: Music Remote Helper. Package / applicationId: `io.github.st34x.musicremote.helper`. Version 0.1.1 (versionCode 2).
- `MediaListenerService` is an empty `NotificationListenerService`; it exists only so `MediaSessionManager.getActiveSessions(ComponentName)` is allowed. No notification is read.
- `BridgeService` is a foreground service (type `specialUse` with an untyped fallback, notification "Music Remote Helper running") that owns the NanoHTTPD server and the `MediaRepo`. `START_STICKY`, `ACTION_START` / `ACTION_STOP` intents. The start path follows the MIT-licensed Media Bridge app (see [`NOTICE`](NOTICE)).
- The **Bridge on** switch is remembered (`Prefs`); `BootReceiver` starts the service again after a reboot or an app update only while the switch is on.
- Nothing fails silently: a start failure is kept (also across process death) and the main screen shows `Server running on 127.0.0.1:28901`, `Server starting…`, `Server stopped`, or `Server NOT running: <reason>`.
- The server binds `127.0.0.1` only. The token (128 bit, hex) is made on first start and kept in app-private SharedPreferences (plain, not encrypted: `EncryptedSharedPreferences` would need another dependency).
- Settings are constants in `Config.kt`: `PORT = 28901`, `PREFERRED_PLAYER_PACKAGE`.

## Install on the phone

1. Copy the APK to the phone and install it (allow installs from that source when asked).
2. Settings, Apps, Music Remote Helper (App info), three-dot menu, **Allow restricted settings**. If the entry is not there yet, do step 3 once first (Android refuses with a "Restricted setting" message and then shows the entry), then come back here and repeat step 3.
3. Settings, Notifications (or Apps, Special access), **Notification access**, switch on **Music Remote Helper**. The app's button "Notification access settings" opens this screen.
4. Battery: in App info, Battery, set **Unrestricted** (on Samsung also add the app to "Never sleeping apps"). The app's button "Battery optimisation settings" opens the system list.
5. Open the app, switch **Bridge on** (allow notifications if asked), tap **Copy** to copy the token, paste it into the plugin once. The status lines show whether notification access is granted, whether the server runs, and the current title/artist.

"New token" makes a new token at once; the plugin has to be given the new one.

## Build

Needs JDK and the Android SDK (platform 36). Gradle 9.8.0 is fetched by the wrapper.

```
export ANDROID_HOME=/path/to/android-sdk
cd helper
./gradlew --no-daemon testDebugUnitTest assembleDebug
```

APK: `helper/app/build/outputs/apk/debug/app-debug.apk`. Unit test reports: `helper/app/build/reports/tests/testDebugUnitTest/`.

The debug APK is signed with the machine's default debug keystore (`~/.android/debug.keystore`). That is fine for this spike; a release signing key is not set up. An APK built on another machine has another signature, so it cannot update over this one (uninstall first).

## Versions pinned

| what | version | where |
|---|---|---|
| Gradle | 9.8.0 | `gradle/wrapper/gradle-wrapper.properties` (sha256 pinned) |
| Android Gradle Plugin | 9.4.1 | `gradle/libs.versions.toml` |
| Kotlin | 2.2.10 (AGP 9 built-in Kotlin, no separate Kotlin plugin) | pulled in by AGP 9.4.1 |
| compileSdk / targetSdk / minSdk | 36 / 36 / 33 | `app/build.gradle.kts` |
| Java source/target | 21 | `app/build.gradle.kts` |
| NanoHTTPD | 2.3.1 (`org.nanohttpd:nanohttpd`) | `gradle/libs.versions.toml` |
| JUnit (tests only) | 4.13.2 | `gradle/libs.versions.toml` |

These versions are pinned so builds are reproducible. There are no AndroidX or Compose dependencies: the UI is a plain `Activity` with an XML layout. Wrapper scripts and `gradle-wrapper.jar` are the stock Gradle 9.8.0 ones (sha256 of the jar: `238e777fcddd7e34f9708186085def2abd6e08e658505b38718d79d74c21abd5`).

## API in short

Full contract: [`../docs/protocol.md`](../docs/protocol.md).

- `GET /v1/health` (no token) gives `{"ok":true,"v":1}`.
- `GET /v1/state[?since=<rev>]` gives `{rev, playing, state, pkg, title, artist, album, pos, dur}`; `304` when `since` equals the current `rev`. `state` is `playing|paused|stopped|none|no-access`.
- `POST /v1/command` with `{"cmd":"play|pause|toggle|next|prev"}` gives `{"ok":true}`, or `400` for an unknown command.
- Every call except health needs the token: the header `X-Bridge-Token`, or (simple mode, no CORS preflight) `?t=<token>` in the query or the field `t` in the POST JSON body (`Content-Type: text/plain` works). Any one matching is enough, else `401`. All responses carry CORS headers; `OPTIONS` gives `204`.

Quick check from a computer with adb: `adb forward tcp:28901 tcp:28901`, then `curl "http://127.0.0.1:28901/v1/state?t=<token>"` or `curl -H "X-Bridge-Token: <token>" http://127.0.0.1:28901/v1/state`.

## Notes and known limits

- `network_security_config` allows cleartext only to `localhost` and `127.0.0.1`. It affects connections the app makes itself; the server does not need it, it is a defence-in-depth default.
- The server also answers `Access-Control-Allow-Private-Network: true` so a Chromium WebView's private-network preflight passes.
- Not done in the spike: like/seek, WebSocket, release signing. Target API 37 needs a re-check of loopback access (`ACCESS_LOCAL_NETWORK`).
- Not yet verified: the app on a real phone with YouTube Music; the unit tests run on the JVM.

## Tests

JVM unit tests (54): token generation and check, constant-time compare, simple-mode auth (query and body token, wrong/missing token, oversized body), command parsing, state JSON shape and escaping, 304 logic, CORS/OPTIONS, session choice, flat JSON parser, and an end-to-end test that starts the NanoHTTPD adapter on an ephemeral loopback port and talks real HTTP to it (including `text/plain` simple-mode POSTs and a check that non-loopback addresses of the machine are refused).
