# Music Remote

Control the music player on your Android phone from Even Realities G2 smart glasses and the R1
ring: see what is playing (title, artist, progress) on the glasses and play/pause, skip to the
next or previous track with a tap or swipe. The first target player is YouTube Music; other
players that publish an Android media session are followed when YouTube Music is not active.

Music Remote is an independent open-source project. It is not affiliated with, endorsed by or
sponsored by Even Realities or Google. "Even Realities", "G2", "R1" and "YouTube Music" are
trademarks of their respective owners and are named here only to describe compatibility.

**Status: early prototype, plugin 0.1.7, helper 0.1.8.** Both parts build and pass their
unit tests; testing on real glasses and phones has just started. Expect rough edges.

**Helper download (debug-signed APK, latest build):**
https://st34x.github.io/music-remote/helper/music-remote-helper.apk (checksum:
`music-remote-helper.apk.sha256` next to it; page: https://st34x.github.io/music-remote/helper/).

What plugin 0.1.7 changed: the album cover now shows on the glasses too, at the top left of the
track screen (144 x 144, 16 grey levels), with the title, artist and time beside it; the menu
and the minimal screen are unchanged. Tracks without a cover (or a helper older than 0.1.6) look
as before. The cover is sent to the glasses only when the track's picture changes and after a
page rebuild (the menu opening or closing), never on the 1 s updates.

What plugin 0.1.6 changed (store review fixes): a double tap now always leaves the plugin, on every
glasses screen (it used to repeat a menu item or wake the minimal screen); a single tap wakes the
minimal screen, and a swipe there opens the volume column. First run without the helper or
token: the glasses say `Install and start Music Remote Helper (Android) on this phone` when the
helper does not answer, and `Open Music Remote on your phone and paste the helper token` when it
does. The glasses header reads `Music Remote`. A stalled helper answer or glasses page call can
no longer hang the plugin, and the glasses page is rebuilt when the app returns to the
foreground. Every glasses container now lies inside the 576 x 288 display.

What plugin 0.1.5 changed: a new phone page. Now Playing shows the album art (from helper 0.1.6),
the player's name, title, artist and album, a pixel progress bar, and buttons for previous, -10 s,
play/pause, +10 s, next and volume with a level meter; it says plainly when the helper is not
found, the token is rejected, notification access is missing or nothing is playing, and walks
through pairing on first run. Settings holds the pairing token (masked; Show, Paste, Save), a
helper download link and the version; Diagnostics (checks, copyable report, events) moved to its
own page. Pixel icons, dark and light theme from the phone setting. The glasses are unchanged.

What plugin 0.1.3 / helper 0.1.4 changed: all control goes through a tap menu at the bottom of the
glasses screen, the same controls, order, gestures and timings as the community "Now Playing"
plugin (previous, seek -10 s, play/pause, seek +10 s, next, volume up/down, minimize), plus its
minimal screen with a volume column; no tap or swipe controls playback directly any more. The
helper gained `volup`/`voldown` (one step of the player's volume), a relative `seek` and the
volume level in the state, and logs audio routing changes (audio mode, communication device,
Bluetooth SCO and outputs, music volume and mute, active players) on its screen to find why sound
can stop while the track time keeps running. Helper 0.1.3 added the on-screen command log; an
untyped host event no longer counts as a tap.

What plugin 0.1.2 changed (store review readiness): the build contains no URL except the
whitelisted `http://127.0.0.1:28901` (the diagnostics panel now runs three checks, all against
that origin), the glasses say `Start Music Remote Helper on your phone` when the helper is not
running, double click calls `shutDownPageContainer(1)`, the token is also mirrored to the
WebView's `localStorage`, and the network permission text says it talks only to the helper on the
phone. See [`docs/privacy.md`](docs/privacy.md).

What 0.1.1 changed:

- **Simple requests.** The plugin no longer sends a custom header: the token travels as `?t=` on
  GET and inside a `text/plain` JSON body on POST, so the Even app's WebView sends plain requests
  with no CORS preflight. The helper accepts this form (and still the `X-Bridge-Token` header).
  Plugin and helper 0.1.1 belong together: an older helper answers the new plugin with 401.
- **Errors on screen.** When the helper cannot be reached the glasses say why: `Helper not
  running`, `Blocked by app`, `Wrong token` or `Helper error`. The plugin's phone page has a
  diagnostics panel (five loopback checks, copyable report). The helper's screen shows whether its
  server is running, starting, stopped or failed with the reason, remembers the server
  switch and starts again after a reboot or an update.

## How it works

```
 G2 glasses / R1 ring
        |  (Bluetooth, handled by the official Even app)
 Even app on the phone
   └─ Music Remote web plugin (page loaded in the Even app)
        |  HTTP on 127.0.0.1:28901, token as ?t= / in the body (no preflight)
 Music Remote Helper (Android app on the same phone)
        |  Android MediaSession API
 YouTube Music (or another player)
```

Two parts:

- **Helper app** (`helper/`, Kotlin, no third-party UI libraries): reads the active media session
  with Android's `MediaSessionManager` and sends play/pause/next/previous to it. It serves a small
  JSON API on `127.0.0.1:28901` only (loopback; other devices on the network cannot reach it).
  Every call except a health check needs a random pairing token that the helper generates and
  shows on its screen. Protocol: [`docs/protocol.md`](docs/protocol.md).
- **Glasses plugin** (`plugin/`, TypeScript + Vite, Even Hub SDK): a web page that runs inside the
  Even app. It polls the helper once a second, draws the track text, a clock and, after a tap, a
  control menu on the glasses. The phone side of the page has the token field, a
  connection status, a diagnostics panel and a short gesture log. Details:
  [`plugin/README.md`](plugin/README.md).

Glasses screen and gestures:

```
> Music Remote     (> playing, || paused, [] stopped)                 09:05
<title>
<artist>
01:23 / 04:56
   |◁　◁◁　■　▷▷　▷|　　vol: △  ▽　　─      (after a tap)
```

| Gesture (temple touchpad or R1 ring) | Action |
|---|---|
| tap | show the menu (play/pause chosen); hides after 5 s |
| swipe down / up (menu shown) | choose the next / previous item |
| tap (menu shown) | run the chosen item |
| double tap (anywhere) | leave the plugin (the system asks to confirm) |
| tap (minimal screen) | back to the full screen with the menu |
| swipe up / down (minimal screen) | open the volume column; then swipes step the volume |

## Install (user)

You need an Android phone (Android 13 or newer) with the official Even app paired to your G2
glasses.

1. **Helper app.** Download the APK from
   **https://st34x.github.io/music-remote/helper/music-remote-helper.apk** (a debug-signed build
   of this repository; compare it with the published `.sha256`), or build it yourself (see Build
   below), and install it on the phone. Then follow [`helper/README.md`](helper/README.md#install-on-the-phone):
   allow restricted settings (needed for sideloaded apps on Android 13+), grant notification
   access, set battery use to Unrestricted, switch the server on and copy the pairing token.
2. **Glasses plugin.** In the Even app open Prototype mode and scan a QR code of, or enter,
   **https://st34x.github.io/music-remote/**. The plugin page is served by GitHub Pages from
   this repository. A packaged `.ehpk` beta build is the alternative; see
   [`plugin/README.md`](plugin/README.md#installing-on-the-phone).
3. **Pair.** On the plugin's phone page paste the token and tap Save. The glasses show the current
   track within a second or two.

## Security and privacy notes

- **Notification access.** Android only lets an app see other apps' media sessions if it holds
  notification-listener access, so the helper must ask for it. The helper's listener service is
  empty: it reads no notifications; it exists only to satisfy that Android rule.
- **Loopback only.** The helper's HTTP server binds `127.0.0.1` and refuses other addresses (a
  unit test checks this). Nothing is sent off the phone; the helper makes no network requests
  of its own (Android's INTERNET permission is declared only because opening a listening socket
  needs it).
- **Pairing token.** 128 random bits, shown in the helper, required on every call except
  `/v1/health`, compared in constant time. "New token" revokes the old one at once. Any app on
  the same phone that knows the token can control playback, so do not share it. The plugin sends
  it in the URL (`?t=`) or the request body; neither side logs it.
- **CORS.** The helper answers with `Access-Control-Allow-Origin: *` and the private-network
  preflight header so the hosted https page may call it; the token is still required.
- **Hosted page.** The plugin page loaded from GitHub Pages is the code in this repository's
  `gh-pages` branch; it talks only to the helper on `127.0.0.1`. The token is stored with the
  Even app's plugin storage on the phone.
- No secrets are kept in this repository.

## Build and test

Helper (JDK 21 and the Android SDK platform 36; Gradle is fetched by the wrapper):

```sh
export ANDROID_HOME=/path/to/android-sdk
cd helper
./gradlew --no-daemon testDebugUnitTest assembleDebug
# APK: helper/app/build/outputs/apk/debug/app-debug.apk
```

Plugin (Node 20.19+ or 22.12+):

```sh
cd plugin
npm ci
npm test          # node:test unit tests
npm run build     # type check + vite build -> plugin/dist/
```

A fake helper for desktop runs without a phone: `node tools/mock-helper.mjs --token devtoken`
(see [`plugin/README.md`](plugin/README.md)).

## Credits

Music Remote was written from scratch, but the approach (a loopback media bridge on the phone
plus a web plugin in the Even app) was first shown to work by community projects. Thanks to:

- [r-tkbyc/takemotions-media-bridge](https://github.com/r-tkbyc/takemotions-media-bridge)
  (MIT): an Android media bridge on 127.0.0.1 built on `MediaSessionManager` and an empty
  notification listener. Since 0.1.1 the helper's service start path, the remembered on/off
  switch and the boot receiver follow its structure closely (written independently, no code
  copied); its MIT notice is kept in [`helper/NOTICE`](helper/NOTICE).
- [r-tkbyc/even-now-playing](https://github.com/r-tkbyc/even-now-playing): a hosted "Now Playing"
  glasses plugin opened through Prototype mode. Its plain loopback requests showed that simple
  (non-preflighted) requests get through the Even app; plugin 0.1.1 uses the same kind.
- [aramood/even-g2-media-remote](https://github.com/aramood/even-g2-media-remote): a G2 media
  remote with a versioned state/command API.

No code from these projects is included here. The built plugin bundles the Even Hub SDK (MIT);
its notice and the Media Bridge notice are in [`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt),
which is also published next to the hosted plugin page.

## License

Apache License 2.0, see [`LICENSE`](LICENSE). Third-party notices:
[`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt) and [`helper/NOTICE`](helper/NOTICE).
