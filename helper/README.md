# Music Remote Helper (spike, 0.1.8)

A small Android app that lets the music-remote glasses plugin, running inside the Even app on the same phone, read and control what the phone is playing. It follows the YouTube Music media session (else the first playing one) and serves a token-protected HTTP API on `127.0.0.1:28901`. The API contract is in [`../docs/protocol.md`](../docs/protocol.md).

- App label: Music Remote Helper. Package / applicationId: `io.github.st34x.musicremote.helper`. Version 0.1.8 (versionCode 9; 0.1.8 sends `play` / `pause` (and `toggle`, resolved to one of them) as a media key press like a Bluetooth headset button: `AudioManager.dispatchMediaKeyEvent(KEYCODE_MEDIA_PLAY / KEYCODE_MEDIA_PAUSE)` when the system's media-key session is the followed one, else `MediaController.dispatchMediaButtonEvent` to the followed session, else `TransportControls` as before; with `TransportControls.play()` some players resumed the clock but not the sound after a pause of a few seconds on Bluetooth. The activity log names the path of every command (`via media-key`, `media-button`, `transport`, `volume`) and adds a second "audio out" line 2 s after each paused -> playing change. The HTTP API is unchanged). 0.1.7 restyles the app to match the plugin's phone page, see "Screens" below, and gets a new launcher icon (HTTP API unchanged). 0.1.6 serves the album art of the followed track (`GET /v1/art` and `artId` in the state, see below). 0.1.5 = 0.1.4 plus review fixes. 0.1.4 adds the `volup`/`voldown` commands (`MediaController.adjustVolume`, one step of the followed session's volume), a relative `seek` (`TransportControls.seekTo`, needs `ACTION_SEEK_TO`), the volume level `vol`/`volMax` in the state, and read-only audio routing lines in the activity log (changes only: audio mode, communication device, Bluetooth SCO, Bluetooth/LE outputs and every output device added or removed (the ones present at start as one "outputs now" line; inputs are not logged; audio lines have their own 20-line buffer), music stream volume and mute, the players Android reports with usage and output device; the helper never changes mode, focus, route or volume on its own). 0.1.3 adds the activity log (last 20, newest first: every command received with its source and what was sent to the player, every play-state change of the followed session with whether any audio is playing, server start/stop), to tell a pause sent by us from one by the player or the system. 0.1.2 pads the screen by the system bars and display cutout (Android 15+ draws edge-to-edge).
- `MediaListenerService` is an empty `NotificationListenerService`; it exists only so `MediaSessionManager.getActiveSessions(ComponentName)` is allowed. No notification is read.
- `BridgeService` is a foreground service (type `specialUse` with an untyped fallback, notification "Music Remote Helper running") that owns the NanoHTTPD server and the `MediaRepo`. `START_STICKY`, `ACTION_START` / `ACTION_STOP` intents. The start path follows the MIT-licensed Media Bridge app (see [`NOTICE`](NOTICE)).
- The server switch (server card at the top of the screen) is remembered (`Prefs`); `BootReceiver` starts the service again after a reboot or an app update only while the switch is on.
- Nothing fails silently: a start failure is kept (also across process death). The server card shows the switch (what you chose) and, in words plus a coloured dot, what really happens: `Server running` (`127.0.0.1:28901 · this phone only`, or the warning text), `Starting…`, `Server not running` (the error, or `No answer from the service` after 8 s) or `Server off`. Diagnostics shows the error in full.
- The server binds `127.0.0.1` only. The token (128 bit, hex) is made on first start and kept in app-private SharedPreferences (plain, not encrypted: `EncryptedSharedPreferences` would need another dependency).
- Settings are constants in `Config.kt`: `PORT = 28901`, `PREFERRED_PLAYER_PACKAGE`, `SEEK_TRUST_MS` (a seek within 4 s of the previous one counts from our own target, because players report the new position late), `AUDIO_SAMPLE_MS` (audio routing sample interval).

## Screens (0.1.7)

Design: see the plugin phone page. Plain Android Views, no AndroidX; dark or light follows the system (`values/` and `values-night/` colours = the plugin's tokens). Pixel icons (`res/drawable/ic_mr_*.xml`, the plugin's 16 x 16 icon set) are drawn by `PixelIconView` at a whole number of device pixels per cell, so they stay hard-edged.

- **Main screen**: header with the Diagnostics glyph; server card (tap anywhere on it to switch); **Now playing** (album art thumbnail, "Playing · <player>" or "Paused · <player>", title, artist; "Nothing playing" or "Can't see the music" otherwise; "Audio output: Sound on / Silent"); **Pairing token** (masked as 20 dots; **Show** shows it for 10 s; **Copy** copies it and shows "Copied" for 2 s; **New token** asks first, because the plugin stops working until it gets the new token); **Setup** rows for notification access and battery use (amber warning while not granted; tap opens the system screen).
- Player names come from the fixed list in `core/PlayerNames.kt`, the same list as the plugin page (`plugin/src/phoneView.ts`; a unit test keeps both equal); an unknown player shows its last package segment.
- The art thumbnail is the picture the running server already holds in memory (`BridgeService.media`), decoded only when `artId` changes; nothing is fetched or written to disk. With the server off the card shows the placeholder.
- **Diagnostics** (separate screen, back returns): **Copy log**, the status report (version, server state with the full error, `token: set (not shown)`, notification access, battery use, player), the activity log and the audio-route log. The copied log never contains the token.

## Install on the phone

1. Copy the APK to the phone and install it (allow installs from that source when asked).
2. Settings, Apps, Music Remote Helper (App info), three-dot menu, **Allow restricted settings**. If the entry is not there yet, do step 3 once first (Android refuses with a "Restricted setting" message and then shows the entry), then come back here and repeat step 3.
3. Settings, Notifications (or Apps, Special access), **Notification access**, switch on **Music Remote Helper**. The app's Setup row "Notification access" opens this screen.
4. Battery: in App info, Battery, set **Unrestricted** (on Samsung also add the app to "Never sleeping apps"). The app's Setup row "Battery use" opens the system list.
5. Open the app, switch the server on (allow notifications if asked), tap **Copy** to copy the token, paste it into the plugin once. The server card and the Setup rows show what is still missing.

"New token" asks for confirmation, then makes a new token; the plugin has to be given the new one.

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
- `GET /v1/state[?since=<rev>]` gives `{rev, playing, state, pkg, title, artist, album, pos, dur, vol, volMax, artId}`; `304` when `since` equals the current `rev`. `state` is `playing|paused|stopped|none|no-access`.
- `GET /v1/art` (0.1.6) gives the current track's album art as `image/jpeg` (`image/png` for a really transparent picture), at most 512 px on the long side and 512 KB, or `404` when there is none. Needs the token like `/v1/state` (so `<img src=".../v1/art?t=<token>">` works). `artId` in the state (null without art) changes whenever the image does.
- `POST /v1/command` with `{"cmd":"play|pause|toggle|next|prev|volup|voldown"}` (`volup`/`voldown` since 0.1.4) or `{"cmd":"seek","by":<ms>}` (signed milliseconds from the current position, since 0.1.4; needs `ACTION_SEEK_TO`) gives `{"ok":true}`, or `400` for an unknown command. See the protocol document for the other error codes.
- Every call except health needs the token: the header `X-Bridge-Token`, or (simple mode, no CORS preflight) `?t=<token>` in the query or the field `t` in the POST JSON body (`Content-Type: text/plain` works). Any one matching is enough, else `401`. All responses carry CORS headers; `OPTIONS` gives `204`.

Quick check from a computer with adb: `adb forward tcp:28901 tcp:28901`, then `curl "http://127.0.0.1:28901/v1/state?t=<token>"` or `curl -H "X-Bridge-Token: <token>" http://127.0.0.1:28901/v1/state`.

## Notes and known limits

- Album art (0.1.6): `ArtLoader` reads the followed session's `MediaMetadata` bitmaps (ALBUM_ART, then ART, then DISPLAY_ICON), falls back to a `content://` URI of the `*_URI` keys only when `ContentResolver` opens it without any extra permission (a `SecurityException` means no art; `http(s)`/`file` URIs are never fetched), shrinks to at most 512 px (JPEG q85, then smaller steps until the result is at most 512 KB; PNG only for a picture with real transparency) and keeps the one result for the current track in memory (`ArtCache`; never written to disk). It is recomputed when the track text or the art source (key and bitmap size) changes, so a poll costs no decoding; only the service's repo reads art, not the screen's (the main screen shows the service's in-memory picture, 0.1.7). A `content://` source is opened only off the main thread, so it appears with the first HTTP poll after the track change; the open, decode and encode run outside the repo's lock (a slow or hung player provider delays only the request that loads it, not the main-thread media callbacks or other requests), and the result is stored only if the track is still the same when the load ends. A player that replaces the picture without changing text or bitmap size is not noticed until something else changes. Art code paths that need real bitmaps (decode, scale, compress) are not covered by the JVM tests; the selection order, size bounds, cap, ladder, cache, `artId` and the HTTP side are.
- `network_security_config` allows cleartext only to `localhost` and `127.0.0.1`. It affects connections the app makes itself; the server does not need it, it is a defence-in-depth default.
- The server also answers `Access-Control-Allow-Private-Network: true` so a Chromium WebView's private-network preflight passes.
- Not done in the spike: like, WebSocket, release signing. Target API 37 needs a re-check of loopback access (`ACCESS_LOCAL_NETWORK`).
- Not yet verified: the app on a real phone with YouTube Music; the unit tests run on the JVM.

## Tests

JVM unit tests (121, all passing; 0 skipped): token generation and check, constant-time compare, simple-mode auth (query and body token, wrong/missing token, oversized body), command parsing, state JSON shape and escaping, 304 logic, CORS/OPTIONS, session choice, album art selection/size ladder/cache/`artId` (`ArtTest`), flat JSON parser, an end-to-end test that starts the NanoHTTPD adapter on an ephemeral loopback port and talks real HTTP to it (including `text/plain` simple-mode POSTs and a check that non-loopback addresses of the machine are refused), and (0.1.7) the screen logic in `core`: server card and now-playing state mapping, the pixel-icon grid (`ScreenModelTest`), token mask and the Show / Copied timers (`TokenMaskTest`), player names incl. equality with the plugin's list (`PlayerNamesTest`), and the Diagnostics report and copied log (`DiagnosticsReportTest`). The views themselves were checked on an API 36 emulator, not by tests.
